# Changelog

## 0.1.0-alpha.1

- First open alpha of CodeZer0 Desktop.
- Electron GUI for the CodeZer0 agent: dark UI, sidebar with workspace
  picker, Plan/Build toggle, sandbox select, and session history.
- Chat transcript with tool-call cards (args, diffs with +/- coloring,
  results) and approval modals showing the diff or command before it runs.
- Provider presets (OpenAI, OpenRouter, Ollama, LM Studio) plus custom
  OpenAI-compatible endpoints; settings stored locally in userData.
- Core tools `read`, `write`, `edit`, `bash`, `grep`, `list_files`, confined
  to the workspace; `AGENTS.md` context and `@file` mentions.
- Offline demo mode exercising the real agent loop and tools.
- Unsigned alpha builds: Windows NSIS + portable, macOS dmg (x64/arm64),
  Linux AppImage, produced by the alpha-release workflow.
- Known limits: no streaming yet, API key stored in plain text locally,
  sandbox is policy-level (not an OS jail).
