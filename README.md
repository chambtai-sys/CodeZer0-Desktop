# CodeZer0 Desktop

**The coding agent from zero — now with a GUI.** CodeZer0 Desktop is the
desktop companion to the [CodeZer0 CLI](https://github.com/chambtai-sys/CodeZer0):
the same minimal, provider-agnostic coding agent, in an Electron app with a
chat transcript, tool-call cards with diffs, and approval modals.

> ⚠️ **Open alpha.** This is `0.1.0-alpha.1`. Builds are **unsigned**, expect
> bugs and rough edges, and things will change. Please report problems and
> ideas via [GitHub issues](https://github.com/chambtai-sys/CodeZer0-Desktop/issues).

## Trailer

[![Watch the trailer](docs/trailer-poster.jpg)](docs/trailer.mp4)

*Click the poster to watch — 38 seconds — the agent, now with a GUI.*

## Screenshots

Real captures of the alpha running on Linux — no mockups.

![Main window](docs/screenshots/01-main-window.png)

_The main window: workspace picker, Plan/Build toggle, sandbox level,
sessions sidebar, and the offline demo one click away._

![Offline demo with tool cards](docs/screenshots/02-offline-demo.png)

_The offline demo running through the real agent loop: tool cards with
diffs, the `bash` result, and the final summary. No API key needed._

![Approval modal](docs/screenshots/03-approval-modal.png)

_Every write, edit, and shell command asks first, showing the diff before
anything touches your files._

![Settings](docs/screenshots/04-settings.png)

_Settings with provider presets — OpenAI, OpenRouter, Ollama, LM Studio, or
any OpenAI-compatible endpoint._

## Features

- **Any model, anywhere** — OpenAI, OpenRouter, Ollama, LM Studio, or any
  OpenAI-compatible `/chat/completions` endpoint with tool calls. Presets are
  built into Settings.
- **Four core tools + two** — `read`, `write`, `edit`, `bash`, plus `grep` and
  `list_files`, confined to the workspace folder you pick.
- **Plan / Build modes** — plan is strictly read-only; build can act.
- **Approvals with diffs** — every write, edit, and shell command shows a
  diff (or the command) in a modal before it runs. Deny and the model is told.
- **Sandbox levels** — `read-only`, `workspace-write` (default), `full-access`.
- **Sessions** — append-only JSONL history in the sidebar; click to revisit.
- **Project context** — `AGENTS.md` / `CODEZER0.md` in your workspace is
  loaded automatically; `@path/to/file` inlines a file into your prompt.
- **Offline demo** — one click runs a scripted fake model through the real
  agent loop and real tools. No API key, no network.
- **Zero runtime dependencies** — plain JavaScript; Electron is the only
  dependency, and the agent core (`src/core/`) has no Electron imports at all.

## Download (alpha)

Grab the latest pre-release from
[GitHub Releases](https://github.com/chambtai-sys/CodeZer0-Desktop/releases):

| OS | File |
| --- | --- |
| Windows | `CodeZer0-Desktop-0.1.0-alpha.1-setup.exe` (installer) or `-portable.exe` |
| macOS | `CodeZer0-Desktop-0.1.0-alpha.1-x64.dmg` / `-arm64.dmg` |
| Linux | `CodeZer0-Desktop-0.1.0-alpha.1.AppImage` |

Builds are **unsigned** in the alpha, so your OS will warn you:

- **Windows:** SmartScreen → "More info" → "Run anyway".
- **macOS:** right-click the app → "Open" (or allow it in
  System Settings → Privacy & Security).
- **Linux:** `chmod +x CodeZer0-Desktop-*.AppImage` then run it.

## Run from source

```bash
git clone https://github.com/chambtai-sys/CodeZer0-Desktop.git
cd CodeZer0-Desktop
npm install
npm start
```

Tests need no Electron install — the core is pure Node:

```bash
npm test
```

## Provider setup

Open **Settings** in the app and pick a preset, or enter a custom endpoint:

| Provider | Base URL | Example model | Key |
| --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | required |
| OpenRouter | `https://openrouter.ai/api/v1` | `anthropic/claude-sonnet-4` | required |
| Ollama | `http://localhost:11434/v1` | `qwen2.5-coder` | none |
| LM Studio | `http://localhost:1234/v1` | `local-model` | none |

Local models need tool-calling support for the agent loop to work.

## Safety model

- The renderer has **no Node access** (`contextIsolation` on,
  `nodeIntegration` off, sandboxed); it talks to the main process through a
  narrow preload bridge.
- Tools are **confined to the workspace** you choose — path escapes are
  rejected — unless you explicitly pick the `full-access` sandbox.
- **Write/edit/bash ask first** (with a diff or the exact command) in
  `workspace-write` mode. Plan mode and the `read-only` sandbox cannot mutate
  anything at all.
- Your **API key is stored locally only**, in the app's user-data
  `settings.json` on your machine. It is never committed anywhere, but in
  this alpha it is plain text on disk — treat that file like a credential.
  OS keychain storage is on the roadmap.
- The sandbox is **policy-level, not an OS jail**: an approved `bash` command
  runs with your user's permissions. Read commands before approving them.

## Architecture

```
src/
  core/            pure Node, unit-tested with node:test, no Electron imports
    tools.js       read/write/edit/bash/grep/list_files, confinement, diffs
    agent.js       agent loop + OpenAI-compatible client
    demo.js        scripted offline model
    sessions.js    JSONL session store
    config.js      settings + provider presets
  main.js          Electron main: window, IPC, approval round-trips
  preload.js       narrow contextBridge API
  renderer/        index.html + styles.css + renderer.js (no build step)
test/              node:test suites for the core
```

The design lessons come from Pi (minimal core, four tools, JSONL sessions),
OpenCode (provider-agnostic, Plan/Build), and Codex (approvals, sandbox) —
same as the CLI. No code was copied from any of them.

## Roadmap

- [ ] Streaming replies
- [ ] OS keychain storage for the API key
- [ ] Signed builds (Windows + macOS notarization)
- [ ] Session resume/branching, file tree panel, `@file` autocomplete
- [ ] Auto-update
- [ ] Shared core with the CodeZer0 CLI

## License

[MIT](LICENSE) © 2026 Perseu. Alpha software — provided as-is, no warranty.
