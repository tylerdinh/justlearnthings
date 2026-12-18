# Walkthroughs: no backslashes outside math: plan

Status: **approved and implemented** (2026-12-14). Branch: `interactive-lesson`.

## The bug

The writer sometimes treats prose as LaTeX and escapes `_`, `%`, `&` and `#` outside `$...$`, writing
`max\_value` or `50\%`. Prose isn't LaTeX, so the backslash shows up on screen.

## The math tutor's patch (math-tutor-plugin `51afd8b`, `2cc3cac`)

It has three parts:
1. **A rule in the prompt** (`PROSE_RULE` in `src/math_tutor/prose.py`):
   > Outside $...$, text is plain: write _ % & # as they are, with no backslash (a backslash
   > there is shown literally). Backslashes belong only inside $...$, where x_1 is a subscript
   > and \_ is a literal underscore, used only when one is displayed.

   It goes into the prose fields' schema descriptions and the lessons skill.
2. **The validator refuses it** (`check_prose` / `stray_backslash`). Prose fields can't have a
   backslash outside `$...$`, except `\$` (a literal dollar sign). Narration and pause prompts are
   spoken, so they can't have any backslash. The writer gets the problem back and fixes it.
3. **The player falls back** (`tokenize` in `web/src/lesson/tex.ts`). In prose, `\_`, `\%`, `\&`,
   `\#`, `\$`, `\{` and `\}` show as the plain character, so older lessons still read right.

The same commit added `check_tex` and SVG sanitizing (blocking `\href`, `\style` and the like).
That's a security change, not this bug, so it isn't part of this plan.

## Decision (confirmed)

Title, chapter titles and summary follow the prose rule: backslashes only inside `$...$`
(`\_` there only for a displayed underscore). None outside it.

## Found while verifying: the board itself added the backslashes (confirmed: load textmacros)

The board shows prose as MathJax `\text{...}`, and `textTex` escapes `_ % & # $ { }` the LaTeX way.
The player's MathJax had only `base` and `ams`, and without `textmacros` `\text{}` prints its
contents literally. So plain `max_value 50% & #1`, written with no backslashes, showed as
`max\_value 50\% \& \#1`. The math tutor's player has the same setup.

Fix in `components/walkthroughs/player/tex.ts`:
- Load MathJax's `textmacros` package. `\text{}` and `\textbf{}` now read `\_ \% \& \# \$ \{ \}`
  as the characters. This also fixes `\text{max\_value}` inside equations and labels.
- textmacros has no `\textbackslash`, `\textasciitilde` or `\textasciicircum`. `textTex` now
  writes a literal `\`, `~` and `^` as `$\backslash$`, `$\sim$` and `$\hat{}$`.

No saved walkthrough has `\text{}` contents that textmacros would reject.

## Changes

1. **`src/core/walkthroughs.ts`**
   - Add `PROSE_RULE` (the tutor's wording) and `strayBackslash(text)`. It returns the first
     backslash outside `$...$` / `$$...$$`, with about 12 characters of context, or null. `\$` is
     allowed. The math pattern is the tutor's `_INLINE_MATH`.
   - In `validateWalkthrough`, each failing field adds
     `<where>: a backslash outside $...$ (near "…"). <PROSE_RULE>`. The fields:
     - `heading`, `text` and `item` text;
     - every `table` header and row cell;
     - pause `choices` and `explain`;
     - the walkthrough `title` and `summary`, and each chapter `title`.
   - `say` and pause `prompt` with any backslash add:
     `<where>: narration and pause prompts are spoken plain text: no backslashes or LaTeX (say math in words, and write _ as it is)`.
   - Unchanged, because they're LaTeX: math `parts`, transform `to`, and art labels (`label`,
     `x_label`, `y_label`, shape `text`).
2. **`src/agent/walkthrough/writer.ts`**
   - Append `PROSE_RULE` to the schema descriptions of `heading`, `text`, `item`, table cells,
     `choices`, `explain`, the walkthrough `title`/`summary` and the chapter `title`.
   - Add "no backslashes or LaTeX" to the `say` and `prompt` descriptions.
   - Add one line to the system prompt's BOARD section, mirroring the tutor's skill: prose fields
     are plain text outside `$...$`; write `max_value`, not `max\_value`; art labels are LaTeX
     throughout.
3. **Player fallback**
   - `components/walkthroughs/player/tex.ts` → `tokenize`: replace
     `s.replace(/\\\$/g, "$")` with `s.replace(/\\([$_%&#{}])/g, "$1")`, the tutor's line.
   - Pause `choices` and `explain` render through `MathInline`, which is shared with Practice and
     shows `\_` literally. Instead of changing `MathInline`, the walkthrough player passes them
     through a new `plainProse(text)` in `src/core/walkthroughs.ts`. It turns `\_ \% \& \# \{ \}`
     outside `$...$` into the plain character. `\$` is left alone, because `MathInline` already
     reads it as a literal dollar.
4. **Docs**
   - `docs/walkthroughs.md` → For developers: one line on the prose rule.
   - Mark this plan approved and implemented.

## Verifying

- `npm run typecheck` and `npm run lint`.
- A scratch script runs `validateWalkthrough` on these cases (the tutor's tests):

  | Case | Expected |
  | --- | --- |
  | `max\_value` in a `text` | refused |
  | `\textbf{Goals}` in a `heading` | refused |
  | `a\_b` in a table cell | refused |
  | `a\_b` in a choice | refused |
  | `Call it x\_1.` in `say` | refused |
  | `Find $a_1$` in an `item` | accepted |
  | `$x\_1$` in a `text` | accepted |
  | `costs \$5` in a `text` | accepted |

  Plus every saved walkthrough in `data/walkthroughs/` still passing.
- `tokenize("max\\_value is 50\\%")` gives `\text{max\_value}`, `\text{is}`, `\text{50\%}` (the
  plain characters, escaped once for TeX), and `$x\_1$` keeps its escape.
- On a scratch copy of the app, a walkthrough edited to have `max\_value` on the board and in a
  choice shows `max_value` in both places.
