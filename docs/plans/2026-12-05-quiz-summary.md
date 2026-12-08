# Quiz result summary: plan

Status: **approved and implemented** (2026-12-05). Branch: `quiz-summary`.

Amended (2026-12-07): after merging the practice redesign (no quiz/exam kinds), the Summary shows for every graded practice set, still by points, in the redesign's list layout.

## Goal

When a quiz is graded (answered in the app or uploaded on paper), the results screen
opens on a **Summary** that shows the share of points earned and keyword topics split
into **strengths** and **growth areas**. Modeled on the math tutor quiz widget's results
card (`math-tutor-plugin/web/src/quiz/main.ts` `renderResults`): score ring, headline,
review actions.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Keyword source | The writer tags each problem with 1–3 keywords |
| Which sets | All graded **quizzes** (in-app and paper). Exams don't show it yet |
| Share of right | **Points share**: "3.5 of 5 points (70%)", partial credit counts |
| Strength vs growth | Per keyword: points earned ÷ points possible across its problems. **≥ 75% = strength**, below = growth area |
| Placement | A **Summary** item at the top of the left question list, selected by default after grading |
| Old quizzes (no tags) | Use each problem's title as its single keyword |
| Interaction | Each keyword lists its question numbers (Q2, Q4) as links that open that question. A **Review growth areas** button reuses the lesson-start flow |
| Storage | Computed on the fly with a pure helper. No change to `PracticeResults` or stored data |
| Message | **None**: numbers and keyword lists only |
| Score visual | **Ring + percent** (inline SVG, app color tokens) |
| Exam tags | The writer tags exams too (one schema). The summary shows for quizzes only |

## Changes

### 1. Data model: `src/core/practice.ts`
- `PracticeProblem` gets `keywords?: string[]`. It's optional so sets already on disk still load.
- `validateProblems`: each problem needs 1–3 keywords, each 1–40 characters after trimming.
  The writer's submit loop already sends validation errors back for another try.
- New pure helper and types:
  ```ts
  export const STRENGTH_THRESHOLD = 0.75;
  export interface KeywordResult { keyword: string; earned: number; possible: number; share: number; questions: number[] }
  export interface QuizSummary { earned: number; possible: number; share: number; strengths: KeywordResult[]; growth: KeywordResult[] }
  export function quizSummary(problems: readonly PracticeProblem[], results: PracticeResults): QuizSummary
  ```
  - A problem's keywords are `p.keywords` when present, otherwise `[p.title]`.
  - Keywords are grouped case-insensitively after trimming. The label is the first spelling seen.
  - Strengths are sorted by share (highest first), growth areas by share (lowest first).
    Ties go by question order.

### 2. Writer: `src/agent/practice/writer.ts`
- `problemSchema` gets `keywords: Type.Array(Type.String(), { description: "1 to 3 short topic keywords." })`.
- `toProblems` trims the keywords, drops empty ones and removes duplicates (case-insensitive).
- `WRITER_SYSTEM` gets this line (draft wording, needs your approval):
  > keywords: 1 to 3 short topic keywords (1–3 words each, lowercase unless a proper
  > noun, e.g. "chain rule", "Bayes' rule") naming the skills the problem tests. When
  > problems test the same skill, use the exact same keyword so results group by it.

### 3. Summary pane: new `components/practice/quiz-summary.tsx`
- `QuizSummaryPane({ set, onOpen, onReviewGrowth })` renders:
  - A ring (SVG, `stroke: currentColor`, track `--jlt-track`) with the rounded % inside,
    next to "**3.5 of 5 points**" (`formatScore`).
  - **Strengths** and **Growth areas** as lists. Each row shows the keyword, its share
    (e.g. `2/2`) and question links (`Q2`, `Q4`) that call `onOpen(n)`. A section with no
    entries is hidden.
  - A **Review growth areas** button when there are growth areas.
- Styling uses the existing tokens and classes from `results-view.tsx`
  (`sec`, `quietButton`, `text-ok`, `text-jlt-mute`) so it matches the app.

### 4. Results view: `components/practice/results-view.tsx`
- `active` becomes `number | "summary"`. It starts at `"summary"` for quizzes and keeps
  today's behavior (first missed question) for exams.
- For quizzes, a **Summary** row goes above the question rows in the left nav.
- The right pane shows `QuizSummaryPane` when `active === "summary"`, and the current
  question detail otherwise.
- Review growth areas calls `lesson.start(opening, claims)` with this opening (draft
  wording, needs your approval):
  > Help me review my growth areas from "<quiz title>": <keyword 1>, <keyword 2>.

  The claims are the graph claims from every problem in a growth area, reusing the
  existing `claims()` helper.
- Untouched: the Score block, "Review what I missed", and "Change your work and grade again".

### 5. Untouched
The grader, the server `grade()` pipeline, API routes, stored `PracticeResults`, the PDF
and `.tex` output (keywords don't print on the paper quiz), and the chat `problem` tool.

## Verification
- `npm run typecheck` and `npm run lint` (what CI runs; the repo has no unit tests).
- In the running app (`npm run dev`):
  1. Write a new quiz with mixed types, answer it in the app with some wrong and one
     partial-credit answer. Check the Summary opens first and that the %, points and
     keyword groups add up.
  2. Click a question link to make sure it opens that question. Click Review growth
     areas to make sure a lesson opens with the expected opening message.
  3. Open a quiz graded before this change to check the title fallback.
  4. Open a graded exam to make sure it still opens on the first missed question with no
     Summary row.
- Before coding, read the relevant `node_modules/next/dist/docs/` guides (AGENTS.md).
  The change only touches client components and plain TS, with no new Next APIs.
