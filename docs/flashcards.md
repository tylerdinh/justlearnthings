# Flashcards

A deck of flashcards written from claims in your knowledge graph. You make and edit the deck here, then practice in JLT or export to [Anki](https://apps.ankiweb.net/).

## Making a deck

Open **Flashcards** in the sidebar, **New flashcard deck** in the command palette (⌘K), **Make flashcards** on a claim or field in the knowledge graph, or the flashcards button in a lesson's header.

- **Select multiple claims** in the graph by holding Command (Mac) or Ctrl (Windows and Linux) while clicking dots. Click again with the same key to deselect a claim. Ordinary clicks open claim details without changing the selection. Choose **Make flashcards** in the floating bar to use the selected claims, or **Clear** to start over.
- **From your knowledge graph**: pick fields, lessons, imported notes, walkthroughs or single claims. Cards are written only from claims in your graph, so a lesson that hasn't added any yet can't make a deck.
- **Cards**: **Front/back** asks a question. **Cloze** shows a sentence with one blank to fill in. **Both** picks the better type for each idea.
- **Options**: optional instructions.

Your Main model writes the cards. Every claim gets at least one, and more only if it holds more than one idea. Large decks are written 40 claims at a time, and cards appear as they're done. If writing stops partway, **Try again** continues from there and keeps the cards you have.

## Editing

- **Edit** changes a card in place. A cloze card has three fields: the full sentence, the blank and an optional hint. The blank is copied exactly from the sentence, where it can appear only once. Math goes in `$…$` and is blanked whole, dollar signs included.
- **Add card** writes your own.
- The names under a card open the claims it came from.
- When the fields, lessons or notes behind a deck gain claims, the deck offers to write cards for just those. A card you deleted isn't offered again.
- Right-click a deck in the sidebar to rename or delete it. Deleting a deck doesn't change your graph.

## Practicing in JLT

Choose **Practice this deck** beside **Export to Anki**. Click the card or press Space to flip it. Use the arrow keys or **Previous** and **Next** to browse. A cloze card shows a blank and any hint before revealing the highlighted answer.

**Shuffle** starts a new order. **Restart** returns to the beginning of the current order. Choose **Back to deck** or press Escape to exit; clicking outside the window doesn't close it. Practice uses the cards available when you start and leaves the saved deck and Anki review history unchanged.

## Exporting to Anki

**Export to Anki** downloads an `.apkg` file. In Anki, choose **File → Import** and pick it.

Cards arrive with your math, in a deck with the same name. They're tagged with their keywords and the titles of the lessons, notes and walkthroughs they came from. They use two note types, **Just Learn Things** and **Just Learn Things Cloze**, which look like Anki's Basic and Cloze.

You can export and import the same deck again:

- New cards are added, and cards you already have aren't duplicated. Your review history stays.
- If a card was edited in both places, the newest edit wins.
- Importing never deletes. Delete a card in Anki too if you no longer want it.
- If you rename a deck here after importing it, rename it in Anki to match. Otherwise the cards you have stay in the old deck, and new ones go to a second deck with the new name.

## Storage

Each deck is one file, `flashcards/<id>/deck.json`, in the [data folder](architecture.md#storage-and-notifications).
