# Walkthroughs

A walkthrough is a narrated, animated explainer in chapters that plays in the app. The narrator reads each line with captions underneath. Text and LaTeX write themselves onto a board as they're said, and equations transform term by term, 3Blue1Brown style. Graphs, points and diagrams animate on an art pane. At multiple-choice predict pauses, the walkthrough stops until you answer. The player is a port of the math tutor's narrated lessons (`create_lesson`), made subject-general.

## Making one

Open **Walkthroughs** in the sidebar, **New walkthrough** in the command palette (⌘K), **Make a walkthrough** on a claim or field in the knowledge graph, or the walkthrough button in a lesson's header.

- **Topics and notes**: type a topic, pick a field, a lesson or a claim from your graph, or add notes (PDF, slides or text). A walkthrough started from a lesson covers the claims the graph has from that lesson.
- **Length**: Short (2–3 chapters, about 3 minutes), Standard (4–6, about 8) or Long (7–10, about 15).
- **Options**: optional instructions.

Writing uses your Main model. One writer call submits the whole walkthrough, and the app checks it and sends problems back for another try (up to 6 turns). A Short walkthrough usually takes under a minute and a few cents.

## Watching

- **Play**: Play starts it. Space or `k` plays and pauses, ← and → step back and forward by line, and the chapter list jumps anywhere.
- **Speed and sound**: change the speed, or turn narration off to read the captions at your own pace.
- **Pauses**: pick an answer to see right or not quite and a one-line explanation, then Continue. Your first pick counts and is saved. Next skips a pause without answering.
- **At the end**: your predictions right, **Practice this** (a practice set on the same topics), **Discuss in a lesson**, and Replay.

## Narration

Each chapter is narrated the first time you reach it, and the next one starts in the background. Clips are saved with the walkthrough, so replays are instant.

- With the video tools installed, the narrator reads it (the same voice as videos), with words timed to the animation.
- Without them, or if a chapter's narration fails, your browser's voice reads it and the animation timing is estimated.
- To install the tools (about 2.3 GB), click **Download tools** on the New walkthrough form, or **Set up natural narration** next to "narrated by your browser's voice" in the player. New video offers the same download.
- If the install finishes while you watch, the narrator takes over from the next chapter. The chapter playing keeps the browser's voice until you replay it.

## Knowledge graph

Each chapter you play through to its end is added to your knowledge graph in the background, as a lesson's steps are. Jumping around in the chapter list doesn't count, and replaying a chapter that's already been added does nothing.

- The graph reads the chapter's narration, its board writing, and each pause's question with its right answer and explanation. Wrong choices aren't read.
- Once a chapter has been added, the walkthrough is listed as a source, tagged "walkthrough", in the chains browser and in Settings → Knowledge graph. Its claims link back to it.
- This follows the same automatic-extraction switch as lessons, and it needs an extractor and auditor model. If one is missing, the chapter is skipped and added the next time you play it.
- To delete a walkthrough, use its row's context menu in the sidebar. The dialog asks whether to **Also remove its graph traces**. That's off by default, so its claims stay. Deleting it as a graph source removes its claims, and **Also delete…** removes the walkthrough too.

## Storage

Each walkthrough lives in `<data>/walkthroughs/<id>/`:

- `walkthrough.json`: the settings, chapters, your answers and usage, including the graph extraction runs;
- `files/`: the notes it was written from;
- `audio/ch<N>/`: one mp3 per line plus `durations.json` with cue times.

## For developers

- **Data model and validator**: `src/core/walkthroughs.ts`. It covers chapters, lines (`say` or `pause`), the board and art actions, and every rule the writer must meet.
- **Writer**: `src/agent/walkthrough/writer.ts`, with the tool schema, the system prompt and an example.
- **Prose versus math**: board text, table cells, choices, explanations and titles are plain text with `$...$` for math. A backslash belongs only inside `$...$` (`max_value`, not `max\_value`), and narration has none. The validator refuses a stray one (`strayBackslash`, `PROSE_RULE` in `src/core/walkthroughs.ts`), and the player shows an old `\_` or `\%` as the plain character. The board's MathJax loads `textmacros`, so the escapes `textTex` adds inside `\text{}` render as the characters.
- **Server**: `src/server/walkthroughs.ts` (writing, answers, narration through `narrateScenes` in `src/server/video-media.ts`, and played chapters for the graph) and the routes under `app/api/walkthroughs/`.
- **Knowledge graph**: the player's `onChapterEnd` posts to `/api/walkthroughs/<id>/chapter-played`. `walkthroughChapterPlayed` queues `extractWalkthroughChapter` (`src/agent/subagents/extraction.ts`) on `chapterGraphText`, and coverage is keyed by the walkthrough id. The graph, and the tutor's `list_sessions` tool, read walkthroughs through the `WalkthroughSourceStore` port. Plan: [docs/plans/2026-12-17-walkthrough-graph-contributions.md](plans/2026-12-17-walkthrough-graph-contributions.md).
- **Security**: model-written LaTeX is untrusted. MathJax's `\mmlToken` can attach a `javascript:` link or a style to math, so `texSvg` (`player/tex.ts`) runs MathJax's safe filter with links, classes, ids and styles off, then keeps only MathJax's own SVG elements and attributes. The validator also refuses `\mmlToken`, `\href`, `\url`, `\class`, `\cssId`, `\style`, `\data`, `\require` and `\unicode`. Custom scenes run in an `allow-scripts` sandbox with their own CSP, and the app's `frame-src 'self'` header (`next.config.ts`) stops a scene navigating away. The CSP blocks every network request it governs. It doesn't govern WebRTC or DNS prefetch. The scene's bootstrap removes the WebRTC constructors and any nested frame (which would bring them back), and the desktop app turns WebRTC's direct UDP and DNS prefetch off (`electron/main.cjs`). In browser mode, `<link rel=dns-prefetch>` and `preconnect` can still leak data in the hostnames they look up. Plan: [docs/plans/2026-12-18-walkthrough-xss.md](plans/2026-12-18-walkthrough-xss.md).
- **Player**: `components/walkthroughs/player/` (the engine, ported from the math tutor) and `components/walkthroughs/walkthrough-player.tsx`.
- **Pages**: `app/walkthroughs/` and `components/walkthroughs/`.
- **Plan**: [docs/plans/2026-12-07-walkthroughs.md](plans/2026-12-07-walkthroughs.md).
