# Getting started

## Install

Download Just Learn Things from [GitHub Releases](https://github.com/tylerdinh/justlearnthings/releases). For running from source, see [Development](development.md).

The app downloads the tools it needs (LaTeX first, video and dictation tools when you use them) into its own folder. It installs nothing else on your computer.

<!-- WHAT WORKS WHERE: the only claims in this file about features by system. Change them together with FEATURE_PLATFORMS in src/core/runtime-status.ts. -->

| | Mac (Apple silicon) | Windows (x64) | Linux (x64) |
| --- | --- | --- | --- |
| Lessons and the knowledge graph | Yes | Yes | Yes |
| Practice sets (PDF, made with LaTeX) | Yes | Yes | Yes |
| Videos | Yes | Yes | Yes |
| Dictation | Yes | Yes | Yes |

### Mac

You need Apple silicon and macOS 14 or later. Open the `.dmg` and drag the app to Applications. The app isn't signed, so macOS blocks it the first time: open **System Settings → Privacy & Security** and click **Open Anyway**.

### Windows

You need 64-bit (x64) Windows 10 or 11. Open the `-setup.exe`. The installer isn't signed, so SmartScreen may say "Windows protected your PC": click **More info**, then **Run anyway**. The app installs for your account only, needs no administrator, and opens when it's done.

Videos run their drawing code in a sandbox, which needs the Windows Firewall service and a drive with file permissions (NTFS). Windows lets every sandboxed app read the environment variables saved for your account, where API keys often are, so before the first video the app takes that permission away. Variables saved for the whole computer stay readable.

To remove it, use **Settings → Apps → Installed apps**. Your [data](#data-privacy-and-usage) stays until you delete its folder.

### Linux

You need a 64-bit (x86_64) desktop system. Videos also need Linux 6.2 or later, which Ubuntu 24.04 has (`uname -r` shows yours): the app runs the code that draws them in a sandbox older kernels can't make.

**Ubuntu, Debian and distributions based on them:** open the `.deb`, or install it from its folder:

```sh
sudo apt install ./Just.Learn.Things-*-amd64.deb
```

`sudo apt remove justlearnthings` removes it. Your [data](#data-privacy-and-usage) stays until you delete its folder.

**Other distributions:** the `.AppImage` is the whole app in one file. Allow it to run and open it:

```sh
chmod +x Just.Learn.Things-*.AppImage
./Just.Learn.Things-*.AppImage
```

**If the AppImage says it can't start:** the app shows web content in a sandbox, so that a page can't reach your files. Ubuntu 23.10 and later let only programs with an AppArmor profile make one. The `.deb` installs that profile; an AppImage can't. Use the `.deb`, or move the AppImage to `~/Applications` and add a profile for it once:

```sh
sudo tee /etc/apparmor.d/justlearnthings-appimage > /dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>
profile justlearnthings-appimage "$HOME/Applications/Just.Learn.Things-*.AppImage" flags=(unconfined) {
  userns,
}
EOF
sudo apparmor_parser -r /etc/apparmor.d/justlearnthings-appimage
```

Don't start it with `--no-sandbox`: that removes the protection instead of allowing it.

## Connect models

If [Claude Code](claude-code.md) is installed and signed in, there is nothing to set up: the app starts on it. For anything else, open **Settings → Providers and keys** and configure a connection:

- **Provider API keys:** use your own account and pay that provider's rates.
- **Subscription connections:** ChatGPT, GitHub Copilot, and Grok use their respective sign-in flows and account limits. They do not silently fall back to API-key billing.
- **[Claude Code](claude-code.md):** use a separately installed and authenticated CLI. Its own configuration controls routing and billing; this is not a subscription-only guarantee.
- **[Custom endpoint](custom-providers.md):** connect one OpenAI-compatible server, including a local model server. Just Learn Things does not install or download models.

Choose **Strong**, **Cheap**, and **Vision** models in Settings. Apart from Claude Code's, there are no factory model selections. New sessions start with Strong; background roles use their assigned slots or role overrides. A model selected inside an existing session belongs to that session and does not change background-role choices.

Optional web search supports Tavily, Brave, Exa, Firecrawl, and hosted Ollama search; configure a key for the engine you want to use. Research can still fetch known URLs without a search key.

## Start a session

Each part of the app shows a short tour the first time you open it. **Skip** ends that one and **Skip all** turns them off. To see one again, open the command palette and choose **Show the tour**.

Choose **Teach** and describe what you want to understand. The agent probes your starting point, presents a plan, and teaches through explanations and checks. Reply naturally to accept or revise the plan.

Use the thinking fields to explain your reasoning, uncertainty, or reaction—not only your selected answer. You can type or dictate. Your confidence is self-reported, not an independent assessment.

Choose **Practice** for problems rather than a lesson. Start from selected graph material or describe material directly. Submit your thinking as you work; the model's committed solution is revealed when the problem concludes. Use **Next problem** when ready to continue.

Sessions are saved locally, including earlier messages when context is compacted. The [keyboard guide](keyboard.md) covers submission, focus, question controls, and cancellation.

## Dictation

Dictation runs on this computer with Cohere Transcribe 2 Nano; your audio is never sent to a service. It knows Arabic, Chinese (Mandarin), Dutch, English, French, German, Greek, Italian, Japanese, Korean, Polish, Portuguese, Spanish and Vietnamese, and leaves out fillers such as "um" and stuttered words.

1. Open **Settings → Dictation**. It shows whether the speech model is ready; if it isn't, set it up there (a one-time download).
2. Choose the language on the same page. **Detect automatically** recognizes it from what you say, less surely when you say only a few words.
3. Use the microphone or **Mod+D** to start and stop. Review the text before sending. **Esc cancellation discards the pending transcript**; stop normally to keep it.

## Use local files in a session

In the desktop app, use the paperclip's **Files** or **Folder** choice, or drag files/folders into the content area, to insert their local paths. Files supports any file type and multiple selections; Folder attaches one directory path, including an empty folder, without expanding or reading its contents. Newly picked or dropped known folders get a trailing directory separator so their Folder icon survives saved messages and reloads; files stay unchanged. Older unmarked paths are not retrospectively classified. The agent can then locate/read supported content on the machine running Just Learn Things under the existing file-access guards; attaching a path does not grant permissions. This is **not an upload**: originals stay where they are. Ordinary browsers cannot expose these local paths through the picker or drag-and-drop; you can paste a full path instead.

The teacher can show a local raster image or request an annotated visual based on it. It can also annotate a figure on a page of a local PDF, such as a diagram on a lecture slide: the visual maker crops the figure from that page itself, so you don't have to screenshot it. Displayed/annotated pictures are saved as session-owned snapshots, so those saved results no longer depend on the original file. This does not snapshot every file attachment.

File tools are read-only but have broad filesystem access under the server's user; they are not confined to a selected folder. The sensitive-path guard blocks known credential/private locations, not all sensitive content. Review what you make available: file content read by an agent may be sent to its configured model provider. See [file-access boundaries](architecture.md#file-access-and-external-services).

## Extract into the graph

For lessons, attach material to a session instead. Use the graph's **Extract files… → Files** or **Folder** picker for Markdown, plain text, or PDFs. This is a separate import flow, not the session's path attachments. Extract files accepts `.txt`, `.md`, `.markdown`, `.rst`, `.org`, `.adoc`, `.tex` and `.pdf` (any letter case); other extensions are turned away with a short message. Each supported file is uploaded for processing; folders organize imported sources.

- Files are limited to **25 MiB each**. Imports queue independently, with up to three files in flight.
- Within the accepted extensions, PDFs are recognized by their `%PDF-` header and converted locally, without OCR. Image-only pages are skipped and counted; scanner text can be inaccurate. Check the import's notices.
- Other files are read as UTF-8. A zero byte in the first 8 KiB causes rejection before source registration or model calls. This catches many binary files renamed to `.txt`, but is not complete binary detection; UTF-16 text is not decoded correctly and is often rejected. Save text as UTF-8.
- Imported text then goes through model-based proposition/chain extraction. Local PDF conversion does not make the whole import offline.
- Completed chunks survive later failures. Retry is explicit and reprocesses the file; unchanged content is not automatically skipped. The file queue does not survive a page reload.

The graph stores propositions and reasoning chains with source provenance, **not mastery scores**. A proposition's presence is not proof that you understood or retained it. Automatic session extraction can be disabled independently of graph rendering.

## Data, privacy, and usage

Chats, graph records, settings, and credentials live on your machine. Packaged desktop data normally lives under:

| OS | Learning-data folder | Downloaded tools |
| --- | --- | --- |
| macOS | `~/Library/Application Support/Just Learn Things/data` | `runtime`, beside `data` |
| Windows | `%APPDATA%\Just Learn Things\data` | `%LOCALAPPDATA%\JustLearnThings\runtime` |
| Linux | `$XDG_CONFIG_HOME/Just Learn Things/data`, or `~/.config/Just Learn Things/data` | `runtime`, beside `data` |

The tools can take several gigabytes. You can delete their folder while the app is closed; it downloads what it needs again. If your Windows account name has letters like ë or 学, there is also a link to that folder in `%ProgramData%`, named `JustLearnThings-` and some letters, because LaTeX can't read such names.

API-key files sit beside `data`, not inside it. They are plaintext that only your account can read (file permissions on macOS and Linux, your private `%APPDATA%` folder on Windows), not an encrypted vault. Keep complete profiles private; do not share credential files or raw debug captures in bug reports.

**Local storage does not mean local-only processing.** Configured models, subscription/CLI services, and web research can receive content. A local custom model is a separate setup choice, not an offline guarantee for other enabled services.

Click the context/cost row beneath the composer for Session stats. Dollar figures estimate known API costs; subscription, CLI, and custom-endpoint usage are not treated as free. See [context, caching, and costs](compaction-accounting.md) for the details.

Update by installing a newer release. Report problems through [GitHub Issues](https://github.com/tylerdinh/justlearnthings/issues), with reproduction steps and the app/OS version rather than private learning records or keys.
