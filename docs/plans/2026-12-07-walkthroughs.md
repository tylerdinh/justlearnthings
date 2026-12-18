# Walkthroughs (interactive lessons): plan

Status: **approved and implemented** (2026-12-07). Branch: `interactive-lesson`.

A **walkthrough** is a narrated, animated explainer in chapters that plays in the app: math writes
itself on, equations transform 3Blue1Brown-style, graphs and shapes animate on cue with the voice,
captions follow along, and multiple-choice predict pauses stop the player until the learner answers.
It is a port of the math tutor's `create_lesson` player
(`math-tutor-plugin/web/src/lesson`, `src/math_tutor/lessons`), adapted to this app. It lives in its
own tab, like Videos and Practice.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Placement | A separate tab, like Videos and Practice. The teacher agent does not use it |
| Name | **Walkthroughs**: sidebar "Walkthroughs", routes `/walkthroughs`, "New walkthrough" |
| Starting one | Mirror Practice/Videos: a `/walkthroughs/new` form (topics, graph claims, uploaded notes) plus the same entry points elsewhere |
| Writer | A one-shot submit agent (`runSubmitAgent`, like the practice writer), Main (teacher) model role |
| Length | Short / Standard / Long control on the form, default Standard |
| Voice | Kokoro from the Videos runtime, or a cloned voice; the browser's voice when that runtime isn't installed |
| Voice choice | A voice selector on the create form, the same options as Videos, default `af_heart` |
| Audio timing | Per chapter, on demand while playing, next chapter prefetched, cached on disk |
| Predict pauses | Multiple choice only, checked instantly in the player, with a one-line explanation |
| Visuals | Full port minus SymPy: board and art actions plus custom scenes. No `number_line`, no `checks` |
| Math rendering | Add `mathjax-full` for the player only (dynamic import). The rest of the app keeps KaTeX |
| At the end | An end card: predictions right (e.g. 2 of 3), **Practice this**, **Discuss in a lesson** |
| Base | Merge `origin/practice-video-redesign` into `interactive-lesson` first and build on its `components/flow` blocks |
| Merge: chooser | Keep the in-app/paper chooser, now for every practice set (no quiz/exam kinds) |
| Merge: summary | Show the Summary for every graded practice set, keeping the points-based numbers |

## Phase 0: merge the redesign

`git merge origin/practice-video-redesign` into `interactive-lesson`. The dry run conflicts in four
files; all the rest merges cleanly.

- **`components/practice/practice-screen.tsx`**
  - Keep the redesign's `PageBar`, `WritingScreen`/`GradingScreen` progress screens, `Countdown`,
    retry and `StatsBar`.
  - Re-add the `pick` state and the `ModeChooser` before `WorkView` for every ready set, not just
    quizzes.
  - The countdown of a timed set starts only after a pick, which drops the redesign's start-on-open.
- **`components/practice/work-view.tsx`**
  - Take the redesign's version, restyled with the flow `button`, `inputBox` and `sectionLabel`.
  - Replace its built-in in-app/paper switch with the `mode` / `onMode` props and the single
    **Change how you take it** link.
  - `mode-chooser.tsx` adopts the flow styles (`Tile` / `button`) so it matches the redesigned
    pages. The wording stays the same, and the exam-only line becomes "The clock starts when you
    choose" for any timed set.
- **`components/practice/results-view.tsx`**
  - Take the redesign's `ListDetail` layout.
  - Add a **Summary** `ListItem` at the top, shown for every graded set and selected by default.
    The right pane shows `QuizSummaryPane`.
  - `quizSummary` keeps points (earned ÷ possible). New sets are 1 point per problem anyway.
  - The redesign deleted `scoreTone`, so the summary rows use the redesign's `Mark`-style tones,
    computed as `earned / possible` per keyword.
  - "Review growth areas" stays.
- **`src/agent/practice/writer.ts`**
  - Take the redesign's kind-less writer and add back the `keywords` schema field, system-prompt
    line and `uniqueKeywords`.
- **`src/core/practice.ts`** merges cleanly. Check that `keywords`, `quizSummary` and
  `STRENGTH_THRESHOLD` survive, and drop `isQuiz` checks elsewhere.
- **Docs**
  - Update the ADR follow-up line in `docs/adr/0001-…md`: sets now open on a chooser, not straight
    into the app.
  - Mark the quiz-summary and mode-chooser plans as amended.
- **Checks:** typecheck, lint, and a click-through of practice: chooser, timed countdown, summary
  and rework.

## Phase 1: data model, `src/core/walkthroughs.ts` (new)

Port `spec.py` to TypeScript.

**Types**
```ts
Walkthrough { title; summary?; chapters: WtChapter[] }                    // 1..12 chapters, ≤150 lines
WtChapter   { title; layout: "split" | "board" | "art"; lines: WtLine[] } // 1..30 lines
WtLine      { say?: string; pause?: WtPause; do: WtAction[] }             // exactly one of say / pause
WtPause     { prompt: string; choices: string[]; answer: number; explain: string } // 2–4 choices
WtAction    = board: heading | text | math | transform | mark | item | table | clear
            | art:   graph | plot | point | tangent | shade | guide | param | let | shape | clear_art
            | custom                                                        // each with optional `at` cue
```
- `pause` changes from the math tutor's free-text prompt to multiple choice. `prompt` is spoken.
  `explain` is the one-line feedback shown after an answer.
- Removed from the math tutor's set: `number_line` and `checks`.

**`validateWalkthrough(w, length)`** ports `Chapter._references`, `_shows_something` and
`Lesson._shape`. It returns every problem with its chapter and line, for the writer's retry loop:
- ids are defined before use, within each chapter;
- `param`/`let` variables are set before use;
- `map` length equals the length of `to`;
- a point has `y` or `on`;
- `{CUE}` names in `say` match the actions' `at`, and there are no stray braces;
- no blank first line;
- no URLs in `custom` html (≤60k characters);
- expressions use the calculator language (the TypeScript port of `widget_names`);
- chapter counts fit the chosen length;
- a walkthrough with more than 2 chapters has at least one pause;
- each pause's `answer` is in range.

**Lengths:** `WALKTHROUGH_LENGTHS = { short: [2,3], standard: [4,6], long: [7,10] }` chapters.

**`WalkthroughRecord`**
- `{ version, id: "wt_<base36>_<hex>", title, status: "writing" | "ready" | "failed",
  createdAt, updatedAt }`
- `config { topics, claimIds, sources, length, voice }`
- `walkthrough?`, `steps?` (start and end times, as in the redesign),
  `progress?`, `error?`, `usage`, `models`
- `answers: Record<"<chapter>:<line>", number>`, the last choice per pause
- `audio: Record<chapter, "ready" | "failed">`

**Score helper:** `predictionScore(record)` returns `{ right, total }`.

**Glossary:** add **Walkthrough** to `GLOSSARY.md` ("Avoid: interactive lesson, lesson (for this),
video").

## Phase 2: storage and server

- **Data folder:** `config.ts` adds `WALKTHROUGHS_DIR = <LH_DATA_DIR>/walkthroughs`. Each
  walkthrough is `<id>/walkthrough.json` with audio in `<id>/audio/ch<N>/`.
- **Store:** `src/store/walkthroughs.ts` mirrors `src/store/practice.ts`: atomic writes, list,
  delete, and uploads in `walkthroughs/uploads/`.
- **Pipeline:** `src/server/walkthroughs.ts` runs `create`, then the pipeline, then `retry` and
  `delete`.
  - **Sources:** read the uploaded notes and claim statements with the same helpers Practice uses
    (capped text).
  - **Write:** `writeWalkthrough` (Phase 3), then validate and save it as `ready`.
- **Audio:** `ensureChapterAudio(id, chapter)`.
  - Each line's `say`, or a pause's `prompt`, becomes one TTS segment. `{CUE}` markers are kept
    so Kokoro returns cue times.
  - It runs `generate_and_save` through `runAppPython` (or `runZonosPython` for a cloned voice),
    the same way `generateNarration` does in `video-media.ts`, writing into `audio/ch<N>/`.
  - It returns per-line `{ file, duration, cues }` from `durations.json`.
  - Jobs are deduplicated per chapter while they run, and the next chapter is prefetched.
  - When `runtimeStatus().ready.videos` is false, it returns `{ browserVoice: true }`, and the
    player speaks with `speechSynthesis` using estimated cue times.
  - Cloned voices are slower (ZONOS). The player shows "Preparing the narration…", as in the math
    tutor.
- **API routes** (`app/api/walkthroughs/…`):
  - `GET/POST /` lists and creates.
  - `GET/DELETE /[id]`.
  - `POST /[id]/retry`.
  - `GET /[id]/audio/[chapter]` returns per-line metadata, synthesizing on demand.
  - `GET /[id]/files/[...path]` serves the audio files.
  - `POST /[id]/answer` takes `{ chapter, line, choice }`.
  - `POST /uploads`.
  - Before writing them, read the route handler guide in `node_modules/next/dist/docs/`
    (AGENTS.md).

## Phase 3: writer, `src/agent/walkthrough/writer.ts` (new)

- **Agent:** `runSubmitAgent<Raw>` with the `submit_walkthrough` tool.
  - The TypeBox schema mirrors Phase 1.
  - `validate` is `validateWalkthrough` and `maxTurns` is 6.
  - It uses the `role: "teacher"` model and reports usage through `onStep`.
- **System prompt:** adapted from `skills/lessons/SKILL.md`, made subject-general. It covers:
  - chapters of one idea each, titled like a table of contents;
  - lines of 1–3 spoken sentences written for the ear, with no LaTeX in `say`;
  - never a blank screen;
  - cue-timed `item`s;
  - transforms with identical surviving parts;
  - one red accent;
  - params for motion;
  - custom scenes rarely, with no URLs;
  - a pause before each key step, written as a multiple-choice question whose wrong choices come
    from real misconceptions, with a one-line `explain`;
  - graphs and plots only when the subject has functions to draw.
- **User prompt:** the topics, the claims as `[id] name: statement`, the source excerpts, the
  length's chapter range and the learner's instructions. It follows `writerPrompt` in practice.
- **Example:** one compact example walkthrough in the prompt, a trimmed `linear-equations.json`
  converted to multiple-choice pauses.

## Phase 4: player, `components/walkthroughs/player/` (new)

Port the vanilla TypeScript modules nearly as they are. They are DOM-based and framework-free:
- `player.ts`: the state machine, cue queue, seeking, and `waiting` at pauses.
- `narration.ts`: server clips loaded by URL, not base64, with the `speechSynthesis` fallback and
  the silent timer.
- `board.ts` and `tex.ts`: MathJax SVG with write-on, transform, mark and prose.
- `art.ts`: graphs, plots, points, tangents, shading, guides, tweens and shapes.
- `custom.ts`: the sandboxed iframe with `srcdoc` and CSP.
- `expression.ts`: the port of `compileExpression` from `shared/answer-check.ts`.
- `plot.ts`: axes and sampling.

Around them:
- **`walkthrough-player.tsx`**
  - A React wrapper that mounts the shell into a ref and dynamically imports `mathjax-full`.
  - It fetches chapter audio from the API, saves pause answers, and keeps the controls: play,
    pause, line back and next, chapter list, speed, narration on/off, Space/k/←/→ and captions.
  - It replaces the math tutor's MCP bridge calls: `callServerTool` becomes `fetch`, and
    `sendMessage`, `updateModelContext` and Save are removed.
- **Pause card**
  - It shows the prompt and 2–4 choice tiles.
  - Choosing one shows "Right" or "Not quite" plus `explain`, marks the right choice, saves the
    answer and enables **Continue**.
  - Answers can't be changed after Continue. Seeking back shows the saved answer.
- **`walkthrough.css`**: ported from `lesson.css`, with the `--l-*` colors mapped onto the app's
  `jlt` tokens and light and dark themes.
- **`package.json`**: add `mathjax-full` ^3.2.2.

## Phase 5: pages and entry points

- **`app/walkthroughs/page.tsx`** redirects to `/walkthroughs/new`.
- **`app/walkthroughs/new/page.tsx`**: a `FormPage` with:
  - Topics: a `ChipField` with graph-claim suggestions and notes files (`NOTES_ACCEPT`), as on the
    redesigned Practice form.
  - Length: `Segmented` Short / Standard / Long.
  - Voice: the Videos voice options and cloned voices.
  - Instructions: optional.
  - `StartAction` "Make the walkthrough".
- **`app/walkthroughs/[id]/page.tsx`**
  - `PageBar` (Walkthroughs / title).
  - While writing, a `ProgressScreen` with a `StepList` (Read your notes, Write), elapsed time,
    and retry on failure.
  - When ready, the player.
  - At the end, the end card: predictions right (e.g. "2 of 3"), **Practice this** (seeds Practice
    with the same topics and claims, like Videos' "Practice this"), **Discuss in a lesson**
    (`useLessonStart` with the walkthrough title and claims) and Replay.
  - `StatsBar` with model and cost.
- **Sidebar:** a "Walkthroughs" link plus recent items (`components/walkthroughs/sidebar-walkthroughs.tsx`,
  like `sidebar-videos.tsx`).
- **Elsewhere:**
  - The command palette gets "New walkthrough".
  - The graph claim panel and group panel get "Make a walkthrough", seeded through sessionStorage
    like `video-seed.ts`.
  - The chat header gets a "Make a walkthrough" button next to the clapperboard, seeded with the
    lesson's topic and plan claims.
- **Docs:** add `docs/walkthroughs.md` (what it is, the data format, audio, limits), and link it
  from `docs/README.md`.

## Out of scope
- The teacher agent making walkthroughs.
- SymPy result checks and `number_line`.
- An offline Save/HTML export.
- Free-text predictions.
- A full writer-review loop.
- Learner script approval.
- Walkthrough answers updating the knowledge graph.

## Verification
- `npm run typecheck` and `npm run lint` after each phase (the repo has no unit-test runner; CI
  runs only these).
- **Phase 0:** a practice click-through on a scratch `LH_DATA_DIR`:
  - the chooser appears for a new set;
  - a timed set's countdown starts after the pick;
  - the summary shows on a graded set and rework works;
  - videos pages still load.
- **Phases 1–4:**
  - Load the math tutor's three example lessons, with pauses converted to multiple choice, into
    the player through a dev seed. Check write-on, transforms, plots, tweens, shapes, custom
    scenes, seeking and pauses.
  - Check Kokoro audio and cue timing with the Videos runtime installed, and the browser-voice
    fallback without it.
- **Phase 5:**
  - Make a Short walkthrough from a topic and from a notes PDF with real models.
  - Answer the pauses and check the end card score, Practice this and Discuss in a lesson.
  - Delete a walkthrough.

## Rough size
- Player port: ~2.2k lines of TypeScript and ~0.5k lines of CSS.
- Core, validator and writer: ~0.9k.
- Server, store and routes: ~0.6k.
- Pages and entry points: ~0.6k.
- The Phase 0 merge resolution is separate.

I suggest landing Phase 0 as its own PR first, or at least its own commit, so your friends can
review the practice merge apart from the walkthroughs.
