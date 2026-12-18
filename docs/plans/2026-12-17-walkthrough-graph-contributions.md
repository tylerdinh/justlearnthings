# Walkthroughs add to the knowledge graph

Status: implemented.

## Today: only lessons (and imported notes) build the graph

```mermaid
flowchart LR
    subgraph Lesson [Lesson chat]
        STEP[Learner passes a plan step's check] --> SLOTS[That step's teacher prose]
        END[Lesson ends: goal passed, or learner moves to another session] --> REST[Prose no passed check claimed]
    end
    NOTES[Graph → Extract files] --> IMPORT[importNotes: whole file, src_… source]
    SLOTS --> RUN[runExtraction chatId, messageIds]
    REST --> RUN
    RUN --> EX[Extractor] --> AU[Identity auditor] --> MERGE[mergeFindings + coverage checkpoint]
    IMPORT --> EX
    MERGE --> LEDGERS[(graph/nodes, chains, coverage)]
    LEDGERS --> VIEW[Graph canvas, chains browser, source settings]
```

- `chat-handler.ts` calls `triggerCheckExtraction` (in `turn-service.ts`) after each answer when `graph.enabled` is on. It queues one `runExtraction` per passed step, per chat, in turn.
- `runExtraction` only reads messages that coverage doesn't already hold. Each batch then runs extract → audit (behind one process-wide lock) → `mergeFindings`, which writes the graph and that batch's coverage fingerprints together.
- Provenance points name the source (`chatId`: the chat id, or `src_…` for notes). The graph snapshot resolves a source's label through the chat store (`sessions`) or `sources.json` (`fileSources`), and the chains browser and source settings list each source as `chat` or `notes`.
- Walkthroughs, videos and practice sets never call into this pipeline. On the server, a walkthrough only saves the learner's pause answers. Nothing tells the server when a chapter has been played.

## After: each chapter a learner plays through adds to the graph

```mermaid
flowchart LR
    PLAY[Player reaches the end of a chapter's last line] --> POST[POST /api/walkthroughs/id/chapter-played]
    POST --> GATE{graph.enabled? chapter not yet covered?}
    GATE -- yes --> QUEUE[Per-walkthrough queue]
    QUEUE --> WEX[extractWalkthroughChapter]
    WEX --> EX[Extractor] --> AU[Identity auditor] --> MERGE[mergeFindings + coverage checkpoint]
    MERGE --> LEDGERS[(graph ledgers)]
    LEDGERS --> VIEW[Graph, chains browser, source settings: a walkthrough source]
```

Decisions already made:

| Question | Decision |
|---|---|
| When | A chapter is extracted when the learner plays it through to its end. Replaying a chapter that's already extracted does nothing. |
| What is read | Narration, board writing (headings, text, items, math, tables), and each pause's question with its right answer and explanation. Wrong choices and art labels are left out. |
| Source | A new `walkthrough` source kind, keyed by the walkthrough id and labelled with its title. It's tagged "walkthrough" wherever notes are tagged "notes". |
| Deleting the walkthrough | The delete confirmation gets the lessons' "Also remove its graph traces" checkbox, off by default. |
| Renaming in the chains browser | Renames the walkthrough itself, as it does for lessons. |
| Which are listed | Only walkthroughs with at least one extracted chapter. |
| Deleting from the graph side | Same as lessons: removes its graph contributions, and the existing "Also delete…" checkbox also deletes the walkthrough. |

## Changes

### 1. Player: report a played chapter

- `components/walkthroughs/player/player.ts`: a new `onChapterEnd(chapter)` option. `advance()` calls it when it leaves a chapter's last line. That happens when the narration of that line finishes, or when the learner continues past a pause that ends the chapter. Jumping with `goto` / `next` / `back` or the chapter list never calls it.
- `walkthrough-player.tsx` passes it through as a prop. `walkthrough-screen.tsx` sends it with a new `walkthroughActions.chapterPlayed(id, chapter)`, fire-and-forget like `answer`.
- A new route `app/api/walkthroughs/[id]/chapter-played/route.ts` handles `POST {chapter}` and replies 202. A bad id or chapter gets 400 or 404.

### 2. Server: queue the chapter

`src/server/walkthroughs.ts` gets `walkthroughChapterPlayed(id, chapter)`:

- It validates the walkthrough (it must be `ready`) and the chapter index.
- It does nothing when `extractionEnabled(effective.graph)` is off, the same switch lessons use.
- Otherwise it adds `extraction.extractWalkthroughChapter(...)` to a per-walkthrough queue on `globalThis`, the same pattern as `turn-service.ts`'s plan-extraction queue. Two chapters that end in quick succession then both run, in turn.
- A missing model or key is logged and skipped, as for lessons. The chapter stays uncovered, so playing it again later retries it.

### 3. Chapter text

`src/core/walkthroughs.ts` gets `chapterGraphText(w, chapter): string`. It reads the chapter's lines in order:

- `say`: the spoken line with `{CUE}` markers removed (the existing spoken-line helper).
- `heading` / `text` / `item`: their text. `math`: its parts joined, between `$$ … $$`. `table`: a Markdown table.
- `pause`: `Question: …`, `Answer: <right choice>` and `Why: <explain>`.

The extractor's view is headed `SOURCE (a narrated walkthrough the learner watched): <title> — chapter N of M: <chapter title>`.

### 4. Extraction pipeline

`src/agent/subagents/extraction.ts` gets `extractWalkthroughChapter({ id, title, chapter, count, chapterTitle, text })`:

- **Single-flight per walkthrough id.** A chapter whose text fingerprint (sha256 of the chapter text) is already in coverage is a no-op.
- **One job, the same stages.** Extract → audit under the audit lock → `mergeFindings`. The merge writes coverage `{ chatId: id, fp, tokens, foldedAt }` together with the graph, as lesson batches do. A walkthrough deleted mid-run never merges, the same guard as for a deleted chat. A long chapter is chunked as notes are; coverage is written once the last chunk merges.
- **Prompt.** It uses the notes-shaped findings schema, since a walkthrough has no message anchors, so `messageId` stays empty, as for notes. The instructions are new, `WALKTHROUGH_EXTRACTOR_INSTRUCTIONS`: this preamble plus the lesson extractor's existing goal and selection paragraphs, word for word, because a walkthrough teaches by arguing as a lesson does:

  > You are the extraction stage of a learning application. You read one chapter of a source — a narrated walkthrough the learner watched, rendered as its narration, board writing and predict questions in playing order — and report what it teaches as findings for the learner's global knowledge graph, building on everything already extracted from this source.

- **The running row** (`RunningExtraction.kind`) gains `"walkthrough"`, labelled `<title> · chapter N`, so the activity dock shows it.
- **Usage** is appended to the walkthrough record as a new `extractions?: ExtractionRunUsage[]`. `graphCosts()` adds it to the graph's cost summary.

### 5. Graph read model

- `GraphDeps` gains a read-only `walkthroughs` lookup, `title(id): string | null`, injected from the server (core can't read the store).
- `graphSnapshot` gains `walkthroughs: Record<id, title>` beside `sessions` and `fileSources`. It counts toward `nodeSessions`, and it labels a walkthrough's cluster with its title.
- `graph-model.ts` / `claim-panel.tsx`: a claim's "Source" section also lists its walkthroughs, each linking to `/walkthroughs/<id>`.

### 6. Sources: listing, renaming, deleting

- **Listing.** `SourceEntry.kind` gains `"walkthrough"`. `createSourceDirectory.read()` adds each walkthrough that has coverage entries, labelled with its title.
  - `chain-table.tsx` tags those groups "walkthrough".
  - `graph-sources.tsx` hints "Walkthrough, N claims".
  - Folder deletion moves walkthrough entries to the parent folder, as it does notes.
- **Renaming** a walkthrough source updates the walkthrough record's title, the same as `renameChat`, and notifies the sidebar.
- **Deleting from the graph side** (`source-deletion.ts`): a walkthrough's traces are removed with the selected batch (`deleteSourcesTraces`, `delete-nodes`). When "Also delete…" is ticked, the walkthrough is deleted too.
  - `DeleteSourceBody` shows the checkbox when sessions or walkthroughs are selected.
  - Wording: "Also delete the 2 selected sessions and 1 walkthrough" (each part only when non-zero).
  - A walkthrough whose extraction is running is refused, as now, by the "an extraction is running" check.
- **Deleting the walkthrough** (sidebar). The dialog gets the "Also remove its graph traces" checkbox, reusing `TRACES_COPY`. `DELETE /api/walkthroughs/[id]?mode=preserve-graph|delete-nodes` then:
  - aborts that walkthrough's running extraction;
  - runs `deleteSourcesTraces(graphStore, {id}, mode)`, which drops its coverage in both modes;
  - removes the record.

  If the graph is kept, its claims stay and their source becomes an unlabelled "missing" source, as after deleting a lesson.

### 7. Docs

- `docs/architecture.md`, "Knowledge graph and imports": walkthrough chapters as a third way in.
- `docs/walkthroughs.md`: a short "Knowledge graph" section.
- `GLOSSARY.md` is unchanged.

### 8. Added after approval: the tutor's graph tools

`list_sessions` (the prober's and practice's map tool, and the auditor's) lists walkthrough sessions by title, as kind `walkthrough`, and `list_propositions` accepts their ids. The tool text now says "every chat, imported-notes file or walkthrough" and "kind (chat/file/walkthrough)". The `WalkthroughSourceStore` reaches the tools through `GraphToolContext`.

## Not changing

- Videos and practice sets still don't add to the graph.
- Walkthroughs aren't extracted when written. Walkthroughs played before this change add nothing until a chapter is played again.
- Wrong pause answers don't block extraction. The graph records what was taught, not how well the learner did, as it does for lessons.

## Verification

- `npm run typecheck`, `npm run lint`.
- A tsx script over the saved walkthroughs prints `chapterGraphText` for one chapter of each, to check the text reads well and holds no wrong choices.
- On a scratch copy of the data dir, I play one short chapter through in the browser. This makes one real extractor and auditor call with your configured models, a few cents. Then I confirm:
  - the walkthrough appears in the chains browser and source settings, tagged "walkthrough";
  - its claims show the walkthrough as their source, linking back to it;
  - replaying the chapter adds nothing;
  - renaming it changes the walkthrough's title;
  - deleting it, with and without "Also remove its graph traces", leaves the graph as described above.
