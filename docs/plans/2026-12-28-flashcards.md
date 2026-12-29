# Flashcards: plan

Status: **built** on `flashcards` (2026-12-28), not merged. Issues: tylerdinh/justlearnthings#52 (flashcards) and tylerdinh/justlearnthings#55 (cloze cards), built together.

A learner makes a **deck** of **flashcards** from claims in their knowledge graph, edits it, and exports an `.apkg` file to Anki. Cards are front/back or **cloze** (fill in the blank). Reviewing and scheduling stay in Anki.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Where decks live | Their own **Flashcards** sidebar section and pages, like walkthroughs |
| What cards are written from | Graph claims only. A lesson with no claims yet says so instead of making a deck |
| Deck size | The model decides. Every chosen claim gets at least one card, more only if it holds more than one idea |
| New claims later | The deck page offers to write cards for just the new claims. Existing cards aren't touched |
| Re-export | Newest edit wins: each note carries the time its card was last edited in the app |
| Anki note types | Our own: "Just Learn Things", with Basic's fields and look, and "Just Learn Things Cloze", with Cloze's |
| Card types | The form offers Both (default), Front/back or Cloze. With Both, the model picks per idea, using cloze for definitions, theorem statements and formulas |
| Cloze test set | Your notes when you give the eval a path to them, otherwise about 30 sentences from openly licensed texts that ship with the repo |

The issues asked for Anki's built-in Basic and Cloze types. Tested with Anki 26.11's import engine, an `.apkg` can't target Basic: Anki adds a second type named "Basic+", because each install gives its built-in types their own ids. Cloze ids are per install too.

## Please check

Smaller choices that weren't asked about. Approving the plan approves these.

1. **Model:** cards are written by the Main model, like practice sets and walkthroughs.
2. **Large decks:** claims are written in batches of 40, one after another, so none are dropped. If a batch fails, **Try again** continues from it and keeps the cards already written.
3. **Create form:** pick fields, lessons, imported notes, walkthroughs or single claims, plus optional instructions. Typed topics and file uploads aren't offered, because cards come only from the graph.
4. **Cards you add by hand** have no claim link. Every card the model writes has at least one.
5. **A deleted claim** leaves its cards in the deck, without the link.
6. **A deleted card** isn't offered again as a new claim.
7. **Tags:** 1 to 3 keywords per card, plus the title of each lesson, note or walkthrough its claims came from. Spaces become hyphens, because Anki tags can't contain them.
8. **Claim links show in the app only,** not on the Anki card.
9. **How a cloze card is stored and edited:** three fields, not Anki's `{{c1::…}}` notation: the full sentence, the blank (words copied exactly from it) and an optional hint. The export writes the notation.
10. **The blank must appear exactly once** in its sentence, so the rest of the sentence can't repeat the answer.
11. **The cloze eval runs by hand,** not in CI, because it calls a model and costs tokens.
12. **Tests in CI:** add an `npm test` script and a CI step. The old suite was removed on purpose on 2026-12-02, and the four test files added since don't run in CI.

## Known limits

- Importing never deletes notes in Anki. A card deleted here after an export has to be deleted there too. The guide will say so.
- Renaming a deck here after exporting puts later cards in a second Anki deck, with the new name. Cards already imported stay where they are. Confirmed in the import test; the guide says to rename it in Anki too.

## Data: `src/core/flashcards.ts`, `src/store/flashcards.ts` (new)

Stored in `<data>/flashcards/<id>/deck.json`, version 1, written atomically like walkthroughs.

```ts
Flashcard  = { id; claims: string[]; keywords: string[]; editedAt }
           & ({ kind: "basic"; front; back } | { kind: "cloze"; text; blank; hint? })
DeckOrigin = { kind: "lesson" | "notes" | "walkthrough"; id; label }
           | { kind: "field"; path: string[]; label }
           | { kind: "claims"; ids: string[]; label }
DeckRecord { version: 1; id; title; createdAt; updatedAt; config: { origins; types: "both" | "basic" | "cloze"; instructions };
             status: "writing" | "ready" | "failed"; pending: string[]; written: string[];
             cards: Flashcard[]; error?; usage; models }
```

- `pending` holds the claims still to write, and `written` those already covered. "New claims" are the origins' current claims that are in neither.
- Text uses the same math text as practice sets (`$…$`, `$$…$$`, bold, italic).

## Writer: `src/agent/flashcards/writer.ts` (new)

A `runSubmitAgent` call per batch, like the practice writer. Rules: one idea per card, the front asks something answerable without seeing the back, the back is short, math stays whole. The validator refuses a card with an empty side, an unknown claim id or no claim, a card type the learner didn't ask for, and a batch that leaves a claim without a card.

Cloze rules, from #55:

- Blank the term the sentence is about: a keyword, a named result, a defined word. Never filler.
- One blank per card. A sentence with two key terms becomes two cards.
- Never blank something the rest of the sentence gives away.
- Math stays whole: a blank is a whole `$…$` expression or has none of it.
- Add a hint when the blank is otherwise ambiguous.

The validator enforces what code can check: the blank is in the sentence exactly once, isn't the whole sentence, and doesn't cut through math. Whether it's a *good* blank is the model's job, and the eval's.

## Cloze eval: `scripts/eval-cloze.ts`, `scripts/eval-cloze/sentences.json` (new)

`npm run eval:cloze` gives the writer each sentence as a claim, then has the model grade every blank against the five rules, one verdict and reason per rule. It prints a table and the pass rate by area. The bundled set has about 10 sentences each for math, science and humanities, with source and license. `-- --notes <file or folder>` uses sentences from your own Markdown or text notes instead. Those are never copied into the repo.

## Export: `src/core/anki-text.ts`, `src/server/anki-package.ts` (new)

- **No new dependency:** Node's built-in `node:sqlite` and `zlib`. The database is built in a temp file and removed afterwards.
- **Stable ids:** the note's guid is the card's id, the note type id is fixed, and the deck id comes from the deck's creation time.
- **Edit time:** the note's `mod` is the card's `editedAt`.
- **Cloze:** `{{c1::blank::hint}}`. Inside a blank or hint, `::` and `}}` are broken up in a way that displays the same. Tested: a raw `::` makes Anki cut the answer short.
- **Text:** escape HTML first, then convert bold, italic and paragraphs, and turn math into `\( \)` and `\[ \]`. No model-written HTML reaches Anki.

## Server and routes: `src/server/flashcards.ts`, `app/api/flashcards/` (new)

| Route | Does |
| --- | --- |
| `GET`, `POST /api/flashcards` | List decks, make one |
| `GET`, `PATCH`, `DELETE /api/flashcards/[id]` | Read, rename, delete. Deleting never touches the graph |
| `POST /[id]/cards`, `PATCH`, `DELETE /[id]/cards/[cardId]` | Add, edit, delete a card |
| `POST /[id]/extend` | Write cards for new claims |
| `POST /[id]/retry` | Continue a failed run |
| `GET /[id]/export` | The `.apkg` file |

A run cut off by a restart shows as failed and can continue, as walkthroughs do.

## Pages: `app/flashcards/`, `components/flashcards/` (new)

- **New deck** (`/flashcards/new`): the form in item 3, built from `components/flow`.
- **Deck** (`/flashcards/[id]`): progress while writing, then the cards with rendered math. Each can be edited in place or deleted and links to its claims (`/graph?claim=…`). The page also has **Add card**, **Export to Anki**, and "N new claims, write cards".

**Ways in:** the sidebar link and section, the command palette, a button in a lesson's header, and **Make flashcards** on a claim and on a field. Those two button rows are already full, so they will wrap.

## Docs

- Glossary: **Flashcard**, **Deck** and **Cloze card**.
- `docs/flashcards.md` guide, linked from `docs/README.md`, plus README and architecture entries.
- `docs/adr/0004`: why exports use our own note types.

## Build order

1. Data, store and export, with tests.
2. Writer, server and routes, with tests, then the cloze eval.
3. Pages and ways in.
4. Docs, `npm test` and the CI step.

## Checks

- **Tests:** text conversion, cloze blanks (math, hints, `::`, braces), escaping, stable ids, edit times, batching, continuing after a failure, new-claim counting, and old or damaged files.
- **Real Anki import** of an exported deck, run by hand with Anki's import engine: both note types, blanks, hints, math delimiters and tags arrive, a second import makes no duplicates, an Anki edit survives an untouched card, and a newer app edit wins.
- Typecheck, lint, and the standalone build and server smoke test, including an export under Electron's Node.
- A click-through in the app, from a lesson to an exported file. Writing real cards and running the cloze eval need a configured model.
- **By you:** open one exported deck in the Anki app, to confirm the math looks right.
