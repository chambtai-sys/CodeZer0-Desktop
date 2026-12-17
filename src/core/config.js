'use strict';
/**
 * Settings load/save. The settings file lives in Electron's userData dir
 * (local machine only — never committed). The API key is stored there in
 * plain text in this alpha; see README "Safety model".
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const PROVIDER_PRESETS = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-4', needsKey: true },
  { id: 'ollama', label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder', needsKey: false },
  { id: 'lmstudio', label: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', model: 'local-model', needsKey: false },
  { id: 'custom', label: 'Custom endpoint', baseUrl: '', model: '', needsKey: false },
];

const DEFAULTS = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
  mode: 'build',
  sandbox: 'workspace-write',
  maxSteps: 25,
  lastWorkspace: '',
};

function sanitize(input = {}) {
  const out = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    if (input[key] !== undefined && typeof input[key] === typeof DEFAULTS[key]) out[key] = input[key];
  }
  if (!['plan', 'build'].includes(out.mode)) out.mode = 'build';
  if (!['read-only', 'workspace-write', 'full-access'].includes(out.sandbox)) out.sandbox = 'workspace-write';
  out.maxSteps = Math.min(Math.max(1, out.maxSteps | 0), 100);
  return out;
}

function loadSettings(file) {
  try {
    return sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return { ...DEFAULTS };
  }
}

async function saveSettings(file, settings) {
  const clean = sanitize(settings);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, `${JSON.stringify(clean, null, 2)}\n`, 'utf8');
  return clean;
}

module.exports = { PROVIDER_PRESETS, DEFAULTS, sanitize, loadSettings, saveSettings };
