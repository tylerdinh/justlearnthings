# Anki exports use our own note types

Decks export with two note types of our own, "Just Learn Things" (Front, Back) and "Just Learn Things Cloze" (Text, Back Extra), copied from the fields and look of Anki's Basic and Cloze. The issues asked for the built-in types, but an `.apkg` can't target them: each Anki install gives its built-in types their own ids, so Anki 26.11 imports a "Basic" from elsewhere as a second type named "Basic+". With fixed ids of our own, every export lands on the same two types.

## Considered options

- **Import as Basic and Cloze** adds a stray "Basic+" on the learner's first import.
- **A text file** (CSV) can target built-in types by name, but the learner has to map fields by hand, and it carries no edit times, so the newest edit couldn't win.

## Consequences

- The note type ids and fields in `src/server/anki-package.ts` can't change: a new id would split a learner's cards over two types.
- A learner who restyles Basic has to restyle these too.
