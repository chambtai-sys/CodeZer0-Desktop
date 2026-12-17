# Contributing to CodeZer0 Desktop

Thanks for helping with the alpha! Bug reports and ideas via GitHub issues
are as valuable as code right now.

## Ground rules

- **Zero runtime dependencies.** Plain JavaScript (CommonJS), no build step
  for app code. Dev dependencies are only `electron` and `electron-builder`.
- **`src/core/` stays pure Node** — no Electron imports there, so it can be
  unit-tested with `node:test` and shared with the CLI later.
- **Safety defaults are not optional:** workspace confinement, approvals for
  write/edit/bash, `contextIsolation` on, `nodeIntegration` off.
- Keep the system prompt in `src/core/agent.js` tiny.

## Develop

```bash
npm install     # electron + electron-builder (dev only)
npm start       # run the app
npm test        # core tests — works without installing Electron
npm run check   # syntax-check every JS file
npm run dist    # package for your OS into dist/
```

## Pull requests

- Add or update tests in `test/` for core changes; `npm test` must pass.
- Keep changes small and focused; describe what you verified.
- Alpha feedback: include your OS, the build you ran, and steps to reproduce.
