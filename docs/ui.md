# Interface spec

The rules for how Just Learn Things looks, reads and moves. Read this before adding or changing any interface.

- If a change needs something this file doesn't allow, ask the maintainer first, then update this file in the same PR.
- The linter checks [some of these rules](#shared-parts). Screens are being rebuilt one at a time, so follow these values in anything you add or change, and leave untouched screens alone.
- The evidence behind the learning rules is in [visual patterns for learning](research/2026-12-30-visual-patterns-for-learning.md).

## Principle

Cut what competes with the idea being learned. Keep what helps someone learn it: clear labels, structure, contrast and explanations.

## Words

**No subtext by default.** Subtext is any line that explains, restates or summarizes what's already on the screen. If a control needs explaining, fix its label or its place.

A sentence is allowed only for:

1. an error, and how to fix it;
2. something that can't be undone;
3. a fact that changes the choice, such as a 1.1 GB download.

Any other new subtext needs the maintainer's approval in the PR.

| Don't | Do |
|---|---|
| "More options: No time limit · only what the notes cover · no past paper · no instructions" | "More options". Once something is set, show only that. |
| A disabled button with "Add a topic or notes" beside it | An enabled button. If it's pressed too early, say what's missing at the field. |
| 70%, 3.5 / 5 and 3.5/5 on one screen | One score |
| "– –" for values that don't exist | Nothing |
| A row of icons with no names | Named actions, or one named menu |

Also:

- Say each thing once on a screen, titles included.
- No tours or coach marks.
- No `·` separators. Use space, a line break or a comma.
- Sentence case. Buttons are verbs: "Make practice set".
- Use the words in the [glossary](../GLOSSARY.md).

## Type

Five sizes, and no others.

| Size | Class | Use |
|---|---|---|
| 28px | `text-title` | Page title |
| 22px | `text-section` | Section heading |
| 18px | `text-read` | Reading: lessons, questions, answers, explanations, flashcards |
| 14px | `text-ui` | Interface: buttons, labels, lists, fields |
| 13px | `text-meta` | Times, counts and shortcuts. Nothing is smaller. |

Three fonts, one job each:

- **CMU Concrete** is for material being learned, including headings inside a lesson. Regular text uses 1.6 line spacing and lines of about 65 characters.
- **Inter** is for the interface, including page titles, scores, times and counts. Use tabular figures where numbers line up.
- **DM Mono** is for keyboard shortcuts only. Code keeps its own monospace style.

KaTeX sets all math.

## Color

Dark only. Ink is the only accent.

| Color | Token | Use | Contrast on the background |
|---|---|---|---|
| `#2b2622` | `--background` | Background | |
| `#383330` | `--card` | Cards and windows | |
| `#f7f5f0` | `--foreground` | Main text, the main button, the selected state | 13.7:1 |
| `#aea69c` | `--jlt-mute` | Secondary text. This is the faintest text allowed. | 6.2:1 |
| `#7d756c` | `--jlt-faint` | Lines and borders, never text | 3.3:1 |
| `#8cbf7a` | `--lh-success` | Right, always with a ✓ | 7.0:1 |
| `#e2816f` | `--lh-error` | Wrong, always with a ✕, and errors | 5.4:1 |
| `#d9b26a` | `--lh-warning` | Partly right, always with a mark | 7.5:1 |

- Text needs at least 4.5:1 against whatever is behind it.
- Color never carries meaning alone.
- In teaching material, color may also link a symbol to its place in a graph. Use it for little else.

## Space and shape

- **Spacing:** 4, 8, 16, 24 or 40px.
- **Corners:** 3px (`rounded-sm`) for buttons and fields, 4px (`rounded-md`) for cards, 6px (`rounded-lg`) for windows and menus.
- **Depth:** no shadows or gradients. Use the card color and a line.
- **Buttons:** one main button on a screen, and it stays enabled. Buttons are 32px high, or 28px in tight places such as toolbars.

## Position

- **One column.** Text and forms are 672px wide at most and centered, whatever the window. Only finished videos grow with it.
- **One starting height.** A page's content starts 40px below the top bar.
- **Short pages sit a little above the middle.** That's a page with one thing on it: Home before there's any work, New lesson, a single choice, or a message such as "That deck is gone". A page with a form, a list or progress starts at the top.
- **Things that belong together stay together.** A question follows its text, and "Try again" sits under the error. When a question and its text don't fit on screen together, the question stays at the bottom.
- **Nothing is shown for a value that doesn't exist:** no dash, and no empty card.

## Learning screens

- Hide an answer until there's an attempt.
- Give the explanation the most space, and the ✓ or ✕ the least.
- Put labels on the thing they describe, not in a legend.
- Mark one or two phrases in a step at most.
- Start confidence with nothing selected. It's optional, and nothing is recorded if it's skipped.

What each screen shows is agreed in that screen's own plan.

## Motion

- Animate only to show a change that matters, never for decoration.
- Nothing animates in response to a keyboard shortcut.
- Keep it under 300ms. Zooming the knowledge graph may take up to 650ms.
- With reduced motion on, use a plain fade.
- Dialogs follow the [dialog contract](dialog-overlay-contract.md).

Videos, walkthroughs and demonstrations are teaching material, so the time limit doesn't apply to them.

## Shared parts

Each of these exists once. Use it instead of copying its styles.

| Part | Where | Notes |
|---|---|---|
| Button | `components/ui/button.tsx` | main, quiet, plain, link or danger. `asChild` for links |
| Card | `components/ui/card.tsx` | |
| Form page, field, choices, number | `components/flow/form-parts.tsx` | `useMissing` says what's missing when the start button is pressed |
| Option row | `OptionsRow`, same file | Pass only what differs from the usual |
| Page layout | `components/flow/page-layout.tsx` | `pageColumn`, `pageTop`, `ShortPage`, `PageNotice` |
| Page header | `components/flow/page-bar.tsx` | Leave the title out when the page shows it as its heading |
| Dialog | `components/host-dialog.tsx` | |

A result row comes with the rebuilt results screen.

The linter rejects new one-off text sizes, faint text, other corners, shadows and `·` separators in components. [Development](development.md) explains how violations from before the rules are tracked.
