# Shared interface parts and linter rules: plan

Status: **approved** (2026-12-30). Both PRs are built, not merged. Follows the interface spec, tylerdinh/justlearnthings#69 (`docs/ui.md`).

The linter stops new drift, then the duplicate parts become one set that every screen already uses. Rebuilding the screens comes after this.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| How the parts arrive | In place: the two button systems merge, and the existing form parts are restyled. Buttons and forms change slightly across the app |
| Titles shown twice | The large page title stays, and the top bar shows only the section, as a link back. A page with no large title keeps its title in the top bar |
| Look, words, type | As in `docs/ui.md` |

## What the tests showed

A prototype of the linter rules, run on `main`:

| Rule | Violations today | Files |
| --- | --- | --- |
| Text sizes outside the five | 698 | 126 |
| `text-jlt-faint` used for text | 75 | 33 |
| Corners outside 3, 4 and 6px | 60 | 40 |
| `·` in interface text | 43 | 23 |
| Drop shadows | 31 | 25 |

- ESLint 9.39, already installed, can record these as a baseline (`eslint-suppressions.json`, 17 KB). With it the current code passes, a new file with a violation fails, and so does one more violation in an old file.
- Fixing an old violation fails the check until the baseline is trimmed with `--prune-suppressions`. So the baseline can only shrink.
- `cn()` silently deletes a custom size name: `text-ui text-foreground` becomes `text-foreground`. Telling tailwind-merge about the five names fixes it.

Not tested: the merged parts in the real screens.

## PR 1: linter rules and text sizes

Nothing on screen changes.

1. **`app/globals.css`:** add `text-title` (28), `text-section` (22), `text-read` (follows `--lh-prose-size`, 18), `text-ui` (14) and `text-meta` (13), with line heights. The old sizes stay until their last user is gone.
2. **`lib/utils.ts`:** register the five names with tailwind-merge.
3. **`eslint-ui.mjs`** (new): the five rules above. Each message says what to use instead and points to `docs/ui.md`. They cover `components/` and `app/`.
4. **`eslint.config.mjs`, `eslint-suppressions.json`:** turn the rules on, with today's violations as the baseline.
5. **`package.json`:** `npm run lint:prune`, to trim the baseline after fixing old code.
6. **Docs:** `docs/development.md` explains the baseline, and `docs/ui.md` names the five classes.
7. **`tests/ui-rules.test.ts`** (new): each rule catches a bad example and allows a good one, and `cn()` keeps the new sizes.

## PR 2: one set of parts

| Part | Today | After |
| --- | --- | --- |
| **Button** | `components/ui/button.tsx` and `components/flow/styles.ts`, each imported by 19 files | One `Button`: main, quiet, plain, link and danger. Links that look like buttons use the same styles. The button strings in `flow/styles.ts` go |
| **Form fields** | `components/flow/form-parts.tsx`: field, choice, switch, number | Same parts, on the new sizes and corners. Numbers use Inter |
| **Option row** | Always shows a summary, set or not | Shows only what's been changed, separated by commas; otherwise just its label |
| **Start button** | Disabled, with a hint beside it | Enabled. Pressed too early, it puts the message beside the field's label, where suggestions can't cover it, and moves there. If tools aren't ready, it says so at their status instead |
| **Page header** | Title in the top bar and on the page | Title on the page only, for the four "new" forms and a deck. Progress screens keep theirs in the top bar, because their heading is the step, such as "Writing the cards" |
| **Card** | Box styles written out in dozens of places | One `Card`. Flashcards and form notices use it first; other screens switch when they're rebuilt |

The dialog already exists as `HostDialog`. The result row waits for the results screen, its only user.

Files: the two button systems' importers (up to 38), the four create forms, `page-bar.tsx`, `step-list.tsx`, `deck-screen.tsx` and `card-view.tsx`. Test ids stay the same, because the tours use them until they're deleted.

## Please check

Choices that weren't asked about. Approving the plan approves these.

1. **Two button heights:** 32px, and 28px for tight places such as toolbars. The form's start button goes from 36 to 32px.
2. **No focus ring on buttons.** The app turns off Tab navigation and hides focus outlines everywhere, but one of the two button systems still draws a ring. The merged one won't.
3. **The baseline only covers TypeScript files.** Styles in `globals.css` (3 shadows, 4 fixed text sizes) and 2 inline font sizes are checked by hand as screens are rebuilt.
4. **Other hand-written `<button>`s stay** until their screen is rebuilt. There are too many kinds to convert safely in one PR.
5. **No page that displays all the parts.** It would be another thing to maintain.

## Checks

- **Both PRs:** typecheck, lint, tests and `next build`.
- **PR 1:** the compiled stylesheet is the same as before, apart from the new sizes.
- **PR 2:** a headless Firefox run on sample data: before and after screenshots of every screen that uses a changed part; each form pressed empty, then filled in; option rows with nothing and something set; no console errors.
- **By you:** a look through PR 2's screenshots, since it touches many screens.

## Order

#68 and #69 merge first, because PR 2 changes the same flashcard files as #68, and PR 1 edits the spec from #69. Then PR 1, then PR 2.

After that: delete the tours and the remaining subtext, then rebuild the lesson.
