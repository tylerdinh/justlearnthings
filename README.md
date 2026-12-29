<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/jlt_banner_dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/jlt_banner_light.png">
    <img src="docs/assets/jlt_banner_light.png" alt="Just Learn Things" width="640">
  </picture>
</p>

<p align="center"><strong>An agent harness for learning.</strong></p>

<p align="center">
  <a href="https://github.com/tylerdinh/justlearnthings/releases">Download</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/tylerdinh/justlearnthings/issues">Issues</a>
</p>

JustLearnThings uses AI agents to give you the freedom to learn anything. It plans and teaches lessons from your current understanding to your goal, keeps what you learn in a knowledge graph, tests it with practice sets, explains it in narrated videos, and turns it into flashcards for Anki.

<!-- ![Just Learn Things teaching session](docs/assets/teaching-session.png) -->

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence, and thinking show it where to start.
2. **Plan.** It works out a dependency map from that starting point to your goal. You can see the plan, and the lesson adapts when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions are repaired before anything is built on them. The aim is for the goal to feel obviously true, not merely familiar.
4. **Practice.** A practice set poses generated problems on topics from your graph or your own notes, with an optional time limit. Take it in the app or on paper; it is scored by question, and the results open on a summary of your strengths and growth areas. You can also practise inside a lesson, where the tutor asks questions in the chat (a practice session).

![A practice set's Summary: the score, strengths and growth areas](docs/assets/practice-summary.png)

**Think out loud.** The thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. This is how the agent gets a detailed picture rather than just a record of right and wrong answers. You can type or use dictation.

**Bring your files.** In the desktop app, attach PDFs, photos, or any other file with the paperclip, or drag them in.

The agent can also research questions in the background, create visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures it crops straight out of your PDFs, such as lecture slides), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the source sessions. You can also import notes.

Future teaching sessions can read the graph instead of starting from scratch. Practice sets and videos can draw their material from it, and [flashcards](docs/flashcards.md) are written from it. It stores the ideas and their connections, not ratings of your ability.

![The knowledge graph: an idea and the chain of reasoning it follows from](docs/assets/knowledge-graph.png)

## Videos

Turn a lesson, ideas from your graph, or your own notes, slides, and papers into a narrated, animated explainer: a landscape **full video** of 5 to 30 minutes, or a vertical **short** of about a minute on one idea. You can review and edit the script before it renders. Rendering runs on your computer, with a one-time download of about 2 GB; only the model calls leave it. The table below says which systems can make them. See [Videos](docs/videos.md).

![A full video with its chapters and takeaways](docs/assets/full-video.png)

## Download

**[Download from GitHub Releases](https://github.com/tylerdinh/justlearnthings/releases)**

- **Mac (Apple silicon, macOS 14 or later):** open the `.dmg` and drag the app to Applications. The first time, open **System Settings → Privacy & Security** and click **Open Anyway**.
- **Windows 10 or 11 (x64):** open the `-setup.exe`. If Windows says it protected your PC, click **More info**, then **Run anyway**.
- **Linux (x64):** install the `.deb` on Ubuntu and Debian, or run the `.AppImage` on other distributions.

The builds aren't signed, which is why Mac and Windows ask. [Getting started](docs/getting-started.md#install) has the details for each system.

<!-- WHAT WORKS WHERE: the only claims in this file about features by system. Change them together with FEATURE_PLATFORMS in src/core/runtime-status.ts. -->

| | Mac (Apple silicon) | Windows (x64) | Linux (x64) |
| --- | --- | --- | --- |
| Lessons and the knowledge graph | Yes | Yes | Yes |
| Practice sets (PDF, made with LaTeX) | Yes | Yes | Yes |
| Videos | Yes | Yes | Yes |
| Dictation | Yes | Yes | Yes |

If you have [Claude Code](docs/claude-code.md) installed and signed in, the app uses it from the start, with no key to enter. Otherwise choose your models, then start a session with what you want to understand. You can use provider API keys, supported subscription connections in the desktop app, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server. Optional web search needs a key for one of the supported search engines; dictation runs on your machine with Whisper. See [Getting started](docs/getting-started.md) for models, search, dictation, files, and notes imports.

## Your keys, your data

- **Your keys and models.** No Just Learn Things subscription or markup. Billing depends on your provider, CLI configuration, subscription, or local setup. The live cost meter estimates known API costs, not subscription, CLI, or custom-endpoint charges.
- **Local storage.** Your chats, graph, settings, and API keys live on your machine. Learning records are plain files you can inspect.
- **External services.** Models run through your configured providers. Model requests send the context needed for the task; web research also contacts its search service. Dictation runs on your machine. Local storage does not mean offline processing.
- **Inspectable behavior.** System prompts are visible and editable. The app is open source under the AGPL-3.0 license.

## Development and support

```bash
npm ci
npm run dev        # http://localhost:3000
```

See the [documentation index](docs/README.md) for development, architecture, and release guides.

Questions, bug reports, and feature requests: [GitHub Issues](https://github.com/tylerdinh/justlearnthings/issues).

Security vulnerabilities: report privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License

[AGPL-3.0](LICENSE)

JustLearnThings is a fork of [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist.
