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

Just Learn Things plans and teaches lessons from what you understand now to what you want to understand. It keeps what you learn in a knowledge graph, and turns it into practice sets, videos, walkthroughs and flashcards.

## How it works

1. **Measure.** The agent finds where your understanding ends on each part the lesson depends on.
2. **Plan.** It maps the steps from there to your goal. You can see the plan, and it changes when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions are repaired before anything is built on them.
4. **Practice.** Take a generated practice set in the app or on paper. It's scored by question, with a summary of your strengths and growth areas.

![A practice set's Summary: the score, strengths and growth areas](docs/assets/practice-summary.png)

In a lesson, you can also:

- **Think out loud.** Type or dictate your reasoning and doubts, so the agent sees more than right and wrong answers.
- **Bring your files.** In the desktop app, attach PDFs, photos or any other file. The agent can show your images and figures from your PDFs, marked up with arrows and labels.
- **Go further.** The agent can research questions in the background, draw visual explanations, and build interactive demonstrations.

## What you can make

**Knowledge graph.** Lessons add the claims you were taught and the reasoning that leads to them, linked back to their sources. You can import notes too. Later lessons can start from the graph instead of from scratch. It stores ideas and their connections, not ratings of your ability.

![The knowledge graph: an idea and the chain of reasoning it follows from](docs/assets/knowledge-graph.png)

**[Videos](docs/videos.md).** Turn a lesson, ideas from your graph, or your own notes, slides and papers into a narrated, animated video: 5 to 30 minutes, or a vertical short of about a minute. You can edit the script before it renders on your computer. The tools are a one-time download of about 1.1 GB.

![A full video with its chapters and takeaways](docs/assets/full-video.png)

**[Walkthroughs](docs/walkthroughs.md).** Narrated, animated explainers that play in the app and pause for your predictions.

**[Flashcards](docs/flashcards.md).** Decks written from your graph, which you can edit and export to Anki.

## Install

**[Download from GitHub Releases](https://github.com/tylerdinh/justlearnthings/releases)**

- **Mac (Apple silicon, macOS 14 or later):** open the `.dmg` and drag the app to Applications. The first time, open **System Settings → Privacy & Security** and click **Open Anyway**.
- **Windows 10 or 11 (x64):** open the `-setup.exe`. If Windows says it protected your PC, click **More info**, then **Run anyway**.
- **Linux (x64):** install the `.deb` on Ubuntu and Debian, or run the `.AppImage` on other distributions.

Mac and Windows ask because the builds aren't signed.

<!-- WHAT WORKS WHERE: the only claim in this file about features by system. Change it together with FEATURE_PLATFORMS in src/core/runtime-status.ts. -->
Lessons, practice sets, videos and dictation work on all three systems.

If [Claude Code](docs/claude-code.md) is installed and signed in, the app uses it with no key to enter. Otherwise, connect a provider API key, a supported subscription, or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), such as a local model server. [Getting started](docs/getting-started.md) covers system requirements, models, web search and dictation.

## Your keys, your data

- **Cost.** You pay your model provider directly, with no subscription or markup from us. The cost meter estimates known API costs only, not subscription, CLI or custom-endpoint charges.
- **Storage.** Your chats, graph, settings and API keys are stored on your computer. Learning records are plain files you can inspect.
- **What leaves your computer.** Model requests send the context they need to your provider, and web research contacts its search service. Dictation runs locally.
- **Prompts.** You can read and edit the system prompts.

## Development and support

```bash
npm ci
npm run dev        # http://localhost:3000
```

The [documentation](docs/README.md) covers development, architecture and releases. Ask questions, report bugs and request features in [GitHub Issues](https://github.com/tylerdinh/justlearnthings/issues). Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0](LICENSE). Just Learn Things is a fork of [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist.
