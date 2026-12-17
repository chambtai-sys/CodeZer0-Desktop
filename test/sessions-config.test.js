'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SessionStore } = require('../src/core/sessions');
const { loadSettings, saveSettings, sanitize, DEFAULTS } = require('../src/core/config');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'codezer0-desktop-'));
}

test('sessions append, list and load (torn lines tolerated)', async () => {
  const store = new SessionStore(path.join(tempDir(), 'sessions'));
  const id = await store.create({ title: 'Fix the bug', workspace: '/tmp/ws' });
  await store.append(id, { type: 'message', role: 'user', content: 'fix it' });
  await store.append(id, { type: 'message', role: 'assistant', content: 'fixed' });
  fs.appendFileSync(path.join(store.dir, `${id}.jsonl`), '{"torn');

  const entries = await store.load(id);
  assert.equal(entries.length, 3);
  const list = await store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Fix the bug');
  assert.equal(list[0].preview, 'fix it');
  assert.equal(list[0].messages, 2);
});

test('session ids cannot escape the store dir', async () => {
  const store = new SessionStore(tempDir());
  await assert.rejects(() => store.append('../evil', { type: 'message' }), /Invalid session id/);
});

test('settings round-trip with sanitization', async () => {
  const file = path.join(tempDir(), 'settings.json');
  assert.deepEqual(loadSettings(file), DEFAULTS);
  const saved = await saveSettings(file, {
    model: 'qwen2.5-coder', baseUrl: 'http://localhost:11434/v1', mode: 'bogus',
    sandbox: 'nope', maxSteps: 9999, apiKey: 'sk-x', injected: 'drop me',
  });
  assert.equal(saved.model, 'qwen2.5-coder');
  assert.equal(saved.mode, 'build');
  assert.equal(saved.sandbox, 'workspace-write');
  assert.equal(saved.maxSteps, 100);
  assert.equal('injected' in saved, false);
  assert.equal(loadSettings(file).apiKey, 'sk-x');
});

test('sanitize rejects wrong types', () => {
  const out = sanitize({ model: 42, maxSteps: 'many' });
  assert.equal(out.model, DEFAULTS.model);
  assert.equal(out.maxSteps, DEFAULTS.maxSteps);
});
