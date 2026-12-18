# Practice mode chooser, larger check card, agentic-loop doc: plan

Status: **approved and implemented** (2026-12-06).

Amended (2026-12-07): after merging the practice redesign (no quiz/exam kinds), the chooser shows for every practice set, and the countdown of any timed set starts after the pick.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Which lesson control | The teach-phase "Check your understanding" bar (`QuestionDockBar`, reveal variant) |
| Check widget look | A taller card with no question preview: heading, a "when you're ready" line, a full-size **Open question** button |
| Chooser scope | Quizzes **and** exams |
| Chooser look | Replaces the work area: title, problem count, two large side-by-side cards |
| Remember the pick | No. An unsubmitted set asks again on every visit |
| Switch links | Both replaced by one **Change how you take it** link that returns to the chooser |
| Doc | `docs/agentic-loop.tex` + compiled `docs/agentic-loop.pdf`, both committed |

## 1. Mode chooser

### `components/practice/practice-screen.tsx`
- New state `picked: "app" | "paper" | null | undefined`. `undefined` means untouched.
- Effective mode: `picked` when set, otherwise the submission's kind (`"answers" in sub` gives `app`,
  `"files"` gives `paper`), otherwise `null`.
- While the work area would show (ready, failed with problems, grading, or graded + rework) and the
  effective mode is `null`, render the new `ModeChooser` instead of `WorkView`.
- Timed exams: the clock-start effect also waits for a mode (`mode !== null`), so the clock starts
  when the learner picks, not when the set loads. Once started, a revisit shows the chooser
  while the clock keeps running (the top-bar timer is unchanged).

### New `components/practice/mode-chooser.tsx`
`ModeChooser({ set, onPick })`, centered in the pane (draft wording):

- Title (`set.title`), then "5 problems" (plus " · 30 minutes" for a timed exam).
- Heading: **How do you want to take it?**
- Card 1, **Take it in the app**: "Answer each question here, then grade your answers."
- Card 2, **Work on paper**: "Download or print the PDF, then upload a PDF or photos of your work."
- Timed exams only, under the cards: "The clock starts when you choose."
- The cards are `<button>`s (`data-testid="mode-app"` / `"mode-paper"`), styled with the
  existing tokens (`border-border`, `bg-jlt-sunk`, `hover:bg-jlt-hover`, `font-ui`/`font-prose`).

### `components/practice/work-view.tsx`
- `WorkView` takes `mode` and `onMode(mode | null)` instead of its own `inApp` state.
- The paper view's "Answer in the app instead" and the form's "Work on paper instead" both become
  **Change how you take it** (`data-testid="change-mode"`), calling `onMode(null)`. Disabled while
  grading, as today.
- Nothing else changes: drafts, uploads, grading and retry work the same.

## 2. Larger "Check your understanding" card

### `components/question-dock.tsx` (`QuestionDockBar`, `variant === "reveal"`)
Replace the one-line button with a card (draft wording):

```
 ▶  Check your understanding

 Read back over the lesson, then open the question when you're ready.

                                        [ Open question → ]
```

- The whole card stays one `<button>` (keeps `data-testid="teach-check-reveal"` and `onExpand`),
  so clicking anywhere or pressing Enter when it's focused still opens the check. The "button"
  inside is a styled `<span>` (primary fill, like `primaryButton` in practice).
- No question preview (the `question` prop is no longer shown for the reveal variant).
- The "Thinking while reading" field above it, the dock height morph and the scroll-collapse
  bar (`variant === "collapsed"`) are unchanged.

## 3. Agentic-loop document

- `docs/agentic-loop.tex`: article class, one TikZ diagram of the turn (POST → preflight →
  build agent → Pi loop with model ⇄ tools, steering and `finishTurn` → SSE stream → settle),
  plus a smaller diagram of background jobs and wake turns.
- Sections follow the overview already given: entry and preflight, agent selection, agent
  construction (table of tool registries), the Pi loop, streaming and settlement, the loop
  across turns (questions, prober→teacher handoff), background jobs, related loops (side
  questions, practice `runSubmitAgent`, Claude Code bridge).
- Built with `latexmk -pdf`; aux files are cleaned so only `.tex` and `.pdf` are added.

## Verification
- `npm run typecheck` and `npm run lint`.
- In the running app:
  1. Generate a quiz: the chooser appears first. Each card opens the right view; the
     "Change how you take it" link returns to the chooser; a reload asks again.
  2. Timed exam: the clock starts only after a pick.
  3. Graded set → "Change your work and grade again" opens the submitted mode directly.
  4. Teach phase: the check card shows, opens on click and on Enter from the reading field.
- Compile the `.tex` with no errors or overfull boxes in the diagram.

Nothing is committed without your go-ahead.
