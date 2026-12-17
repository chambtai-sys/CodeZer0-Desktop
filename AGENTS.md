# CodeZer0 Desktop — agent notes

- Electron app, plain JavaScript (CommonJS), no build step. Zero runtime
  dependencies; dev deps only: electron, electron-builder.
- `src/core/` is pure Node (no Electron imports) and unit-tested with
  `node:test`. Run `npm test`; it must pass without Electron installed.
- Syntax-check with `npm run check`.
- Renderer: no Node access, contextIsolation on, narrow preload bridge only.
  No external fonts/CDNs; system fonts and inline SVG.
- Safety: workspace confinement and approval modals are defaults, not
  options to quietly weaken. API key lives only in userData settings.json.
- Keep the system prompt in `src/core/agent.js` tiny.
- Open alpha: builds are unsigned; version is 0.1.0-alpha.1.
