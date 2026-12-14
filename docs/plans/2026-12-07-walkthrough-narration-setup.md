# Walkthrough narration falls back to the browser voice: plan

Status: **approved and implemented** (2026-12-07). Branch: `interactive-lesson`.

## What's wrong

Every walkthrough on this Mac is read by the browser's voice, whatever voice was picked.

**Cause: the video tools were never installed.** `GET /api/runtime` on the running server reports:

| Piece | State |
| --- | --- |
| tex | ready |
| uv, python, video-env, kokoro, ffmpeg | missing |
| whisper-env, whisper-model, zonos-env, zonos-model | missing |

Videos is at stage `needs-choice` (about 850 MB still to download) and Voice (cloned voices) is
also `needs-choice`. `runtime/` holds only `tex/`. `narrateChapter`
(`src/server/walkthroughs.ts:232`) checks `runtimeStatus().ready.videos` first and returns
`{ browserVoice: true }` without trying Kokoro. That's why all four walkthroughs in
`data/walkthroughs/` have an empty `audio` map: narration was never attempted, so it never failed.

The cloned voices fall back for the same reason, plus their own Voice tools (ZONOS), which are
also missing.

**Why it's easy to miss.** The walkthrough form offers every Kokoro voice whether or not the tools
are there. The only hint is one line ("Until the video tools are set up (New video), your browser's
voice reads it."), and it sits inside the collapsed Options row. The form has no way to install
the tools from where you are.

**A second bug, which bites after the install.** The runtime job starts with every piece marked
`missing`. The first `runtimeStatus()` call after a server start only kicks off the check
(`src/server/runtime/setup.ts:285`). So the first chapter request after a restart can still get
`browserVoice: true` with the tools installed. The player then remembers that answer for the
chapter until the page reloads.

## Decisions (confirmed)

| Question | Decision |
| --- | --- |
| Where to offer the install | On the walkthrough form (a setup card) and in the player when it falls back |
| Kokoro tiles while the tools are missing | Stay pickable. The pick is saved and used once the tools are in |
| Install finishing mid-watch | Chapters not yet played ask again, so Kokoro takes over from the next chapter |

## Changes

1. **Wait for the first tools check before deciding** (`src/server/walkthroughs.ts`).
   - In `narrateChapter`, when `runtimeStatus().checked` is false, `await refreshRuntimeStatus()`
     before reading `ready.videos`.
   - Import `refreshRuntimeStatus` from `./runtime/setup.ts`, where `runtimeStatus` already comes from.
2. **Setup card on the form** (`components/runtime-status.tsx`, `components/walkthroughs/create-form.tsx`).
   - Add `WalkthroughSetupNote({ status })`, shaped like `VideoSetupNote`:
     - nothing while the status is unchecked or Videos is ready;
     - the card while Videos is at `needs-choice`;
     - `Setting up… (n%)` while installing;
     - the failure note if the install failed.
   - The card's buttons are the Videos card's: **Download tools** (`useRequestFeature("videos")`)
     and **Use my own tools…**. Its copy:
     > Narration in a natural voice needs the video tools, about 2.1 GB (Python, ffmpeg, the Kokoro
     > voice model). Until they're in, your browser's voice reads it.
   - Show it above Start, outside Options, and drop the old one-line note from Options.
   - On a Mac without Apple silicon, show nothing: the browser voice is the only option there.
3. **A line in the player when it falls back** (`components/walkthroughs/walkthrough-player.tsx`).
   - The header line already reads `n chapters · narrated by your browser's voice`.
   - When a chapter came back `browserVoice` and Videos is at `needs-choice`, append
     **· Set up natural narration**. It starts the same download (`useRequestFeature("videos")`).
   - While installing, that part reads `· Setting up narration (n%)`. If the install fails, it
     reads `· Narration setup failed` and links to Settings → Tools.
   - The player gets the status from `useRuntimeStatus()`. `WalkthroughPlayer` takes no new props.
4. **Switch to Kokoro from the next chapter** (`components/walkthroughs/player/engine.ts`).
   - Add `engine.retryNarration(fromChapter)`. It forgets the cached `browserVoice` answers (and
     the failed-fetch nulls) for chapters after `fromChapter`, so their next `clips()` call asks
     the server again.
   - The player calls it with the current chapter once `useRuntimeStatus()` turns `ready.videos`
     true.
   - The current chapter keeps the browser voice. Replay and any chapter after it get Kokoro.
5. **Docs.**
   - `docs/walkthroughs.md` → Narration: the form and the player offer the download, and the
     next chapter switches once it's in.
   - Mark this plan approved and implemented.

Cloned voices need no new UI. Their tiles stay disabled with **Set up…** until Voice is ready, as
they are now. Their narration also needs Videos ready, which items 2 and 3 cover.

## Verifying

- **Typecheck and lint:** `npm run typecheck` and `npm run lint`.
- **Before installing (this Mac as it is):**
  - The form shows the card above Start.
  - The player shows "· Set up natural narration".
- **Install:** you click Download tools. It is about 850 MB, and I won't start it for you. Then:
  - the card and the player line show progress, then disappear;
  - mid-watch, the next chapter plays in Kokoro, and `audio/ch<N>/l<M>.mp3` plus
    `durations.json` appear;
  - after a server restart, chapter 1 plays in Kokoro straight away (the race in item 1).
- **Cloned voice:** tried only if you also install Voice (about 3.4 GB) and record one.
