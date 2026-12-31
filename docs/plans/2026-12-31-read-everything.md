# Read everything the learner attaches: plan

Status: **approved** (2026-12-31). For tylerdinh/justlearnthings#74. Comes after [one model for everything](2026-12-31-one-model.md).

Notes added to a practice set, walkthrough or video are read in full: typed text, handwriting, scans and pictures. Any page that couldn't be read is named. A picture can be pasted into a lesson.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Which model reads pages | The app's one model |
| Typed pages | Keep the PDF's own text. The model adds only what that text lacks |
| Page limit | None |
| Cutting | None. The 60,000 and 80,000 character cuts go |
| Choosing pages | The chip shows the pages and lets the learner change them |
| Pages that can't be read | Carry on and name them. Stop only if nothing could be read |
| What counts as notes | PDFs, slides, and PNG or JPEG photos |
| Seeing what was read | Yes, view only |
| iPhone photos (HEIC) | Dropped. This is a desktop app |

## To confirm with this plan

1. **Which pages use the model.** This replaces "every page". A plain typed page uses its own text and costs nothing. The model reads only pages with no typed text, pen marks or a real picture. When the app isn't sure, the model reads the page.
2. **Each page is read once.** The reading is saved for that file, so using the same notes in another set, walkthrough or video costs nothing. It's deleted with the last thing that used the file.
3. **No OCR.** It would add a download and only help with printed scans. On handwritten maths, the main reason for this work, it trails the best general models. See [Why not OCR](#why-not-ocr).
4. **Notes bigger than the model can hold.** We cut nothing, but the model has a limit. Send as many pages as fit, in order, and name the rest: "Pages 410 to 600 of Textbook.pdf didn't fit your model." If the limit isn't known, send everything.

## PR 1: the reader, in practice sets

1. **`src/agent/notes/page-reader.ts`** (new). One call per page that needs it, built on `runSubmitAgent` like `readPage`. It gets the page picture and the page's typed text, and returns what the text lacks: handwriting, figures in words, lost equations. It can also say the page is blank. It copies mistakes as written and marks what it can't make out as `[illegible]`.
2. **`src/server/notes-reader.ts`** (new). Takes a file and a page range. Returns each page's text, and whether it was read, blank or unread.
   - PDF: typed text from `documentToMarkdown`, picture from `renderPdfPages`. Pen marks and pictures are found from the page's drawing commands and annotations. Logos and backgrounds that repeat across pages don't count.
   - Slides: text from `extract_pptx.py`, picture from its slide renders. Without LibreOffice there are no renders, so each embedded picture is read instead, and slides with charts are named as unread, with the reason.
   - Photo: one page, sized by the existing image resizer.
   - Text file: used as it is.
   - Four pages at a time, as grading does. A page that fails is tried once more.
3. **Saved readings**, keyed by the file's contents.
4. **`src/server/practice.ts`.** Notes and the past paper both use the reader. `capTexts` and both character limits go. A new "Reading your notes" step comes before writing and shows "12 of 28 pages", counting only pages the model reads.
5. **Page range.** `PracticeFile` gains an optional range, checked when the config is parsed. Slides get a real page count when they're added; today it's always 1.
6. **Chip.** A PDF or deck shows "61 pages", or "pages 1 to 24 of 61" after a change. Clicking it opens two number fields, From and To.
7. **Photos as notes.** `uploadNotes`, `createPractice` and the file picker accept PNG and JPEG.
8. **Finished set.** One line names unread pages, or pages that didn't fit. A quiet "Read from notes" button opens a dialog with each page beside its reading. Both appear only when there's something to show.
9. **Records.** `PracticeSet` gains the list of unread pages and the cost of reading notes. Old sets open unchanged.
10. **Docs.** `docs/practice.md`.

## PR 2: walkthroughs and videos

1. Both use the reader, and lose their own `fileText`, `capTexts` and `capEvenly`.
2. The same chip, photos, unread line and "Read from notes" dialog.
3. Videos keep dropping slides that only build up to the next one, but only when the reading adds nothing. Those pages are never reported as unread.
4. Slide pictures still reach video scenes as they do now.
5. Docs: `docs/walkthroughs.md` and `docs/videos.md`.

## PR 3: paste a picture into a lesson

1. **`components/path-input.tsx`.** When the clipboard has a picture and no text, save it and insert the usual file chip. With text on the clipboard, paste the text, as now.
2. **Saving.** A new route stores the picture in the app's data folder, with the same checks as other uploads: PNG or JPEG by content, and a size limit.
3. **Reading.** The teacher's read tool can always open that folder, even when file access is restricted. Nothing else in the data folder becomes readable.
4. **Deleting.** Deleting a lesson deletes its pasted pictures. One that no lesson mentions is removed after 30 days.
5. Docs: "not an upload" in `docs/getting-started.md`.

## Why not OCR

- [Tesseract's own FAQ](https://tesseract-ocr.github.io/tessdoc/FAQ.html) says it won't work very well on handwriting, because it's designed for printed text.
- Newer OCR models do better but still trail. In [an August 2026 test](https://arxiv.org/pdf/2608.18586) of handwritten maths over several lines, scored out of 100 for matching the page, the best OCR model got 74.7 on easy pages and the best general model 88.8. On hard pages it was 42.2 against 55.8, so every reader makes mistakes there. The gap depends on the model: GPT-4o scored below the best OCR model on the easy pages. Today's strongest models weren't tested.
- [PaddleOCR-VL](https://huggingface.co/PaddlePaddle/PaddleOCR-VL) is about 2 GB to download. How fast it runs without a graphics card wasn't checked.

If reading printed scans turns out to cost too much, OCR can be added inside `notes-reader.ts` later without changing any screen.

## Checks

- Tests with a stand-in model: which pages need the model, typed text kept word for word, blank against unread, one more try, a second set reusing readings, pages that don't fit, old records, paste, and deletion.
- Test PDF with typed, scanned, pen-stroke and blank pages: every page with content is read or named, and plain typed pages make no call.
- Forms, chip, dialog and finished set looked at in the running app at three window sizes.
- On at least 30 real pages (tablet, scan, photo, annotated slides), count misread symbols, mistakes fixed in silence, and pages wrongly treated as plain text. This needs your pages and your model, so I'll ask before running it.

## Out of scope

HEIC, editing a reading, OCR, Import notes in Settings, and taking photos from a phone.

## Order

Once this plan is approved, #74 is updated with the decisions above. The branches start from tylerdinh/justlearnthings#73, because these screens changed there. They can't merge until tylerdinh/justlearnthings#69 to #73 have.

## Risks

- **A page wrongly treated as plain text.** Light pencil or a small drawing could be missed. The check on real pages measures this.
- **Cost.** A 600-page scanned book is 600 calls the first time. The page count on the chip is the only warning.
- **Misreadings.** A misread page can end up in a question and its key. "Read from notes" shows it, but doesn't prevent it.
