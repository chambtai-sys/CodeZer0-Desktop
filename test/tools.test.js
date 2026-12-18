'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ToolBox, unifiedDiff } = require('../src/core/tools');

function tempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'codezer0-desktop-'));
}

test('write/read/edit round-trip with diffs', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  const written = await box.execute('write', { path: 'a.txt', content: 'one\ntwo\n' });
  assert.match(written.content, /Wrote a\.txt/);
  assert.match(written.diff, /\+one/);

  const read = await box.execute('read', { path: 'a.txt' });
  assert.match(read.content, /1 {2}one/);

  const edited = await box.execute('edit', { path: 'a.txt', old_text: 'two', new_text: 'three' });
  assert.match(edited.diff, /-two/);
  assert.match(edited.diff, /\+three/);
  assert.equal(fs.readFileSync(path.join(ws, 'a.txt'), 'utf8'), 'one\nthree\n');
});

test('edit enforces unique old_text', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  await box.execute('write', { path: 'a.txt', content: 'x x x' });
  const dup = await box.execute('edit', { path: 'a.txt', old_text: 'x', new_text: 'y' });
  assert.match(dup.content, /not unique/);
  const missing = await box.execute('edit', { path: 'a.txt', old_text: 'zzz', new_text: 'y' });
  assert.match(missing.content, /not found/);
});

test('paths are confined to the workspace', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  const escape = await box.execute('read', { path: '../outside.txt' });
  assert.match(escape.content, /escapes the workspace/);
  const writeEscape = await box.execute('write', { path: '../../evil.txt', content: 'x' });
  assert.match(writeEscape.content, /escapes the workspace/);
  assert.throws(() => box.resolvePath('/etc/passwd'), /escapes/);
});

test('full-access sandbox lifts confinement', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws, sandbox: 'full-access' });
  // Anchor at the workspace's own root so the expectation matches on
  // Windows too, where a bare '/tmp/x.txt' resolves against the
  // workspace drive, not the process working directory's drive.
  const outside = path.join(path.parse(ws).root, 'tmp', 'x.txt');
  assert.equal(box.resolvePath(outside), outside);
});

test('read-only sandbox blocks mutating tools', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws, sandbox: 'read-only' });
  assert.match((await box.execute('write', { path: 'a.txt', content: 'x' })).content, /read-only/);
  assert.match((await box.execute('bash', { command: 'echo hi' })).content, /read-only/);
  assert.equal(box.definitions('build').length, 3);
});

test('bash runs, reports exit code, truncates and times out', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  const ok = await box.execute('bash', { command: 'echo hello' });
  assert.match(ok.content, /hello/);
  assert.match(ok.content, /exit code 0/);
  const slow = await box.execute('bash', { command: 'sleep 5', timeout: 1 });
  assert.match(slow.content, /timed out/);
});

test('grep and list_files skip noise directories', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  await box.execute('write', { path: 'src/a.js', content: '// TODO fix\n' });
  fs.mkdirSync(path.join(ws, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'node_modules', 'b.js'), '// TODO ignored\n');
  const grep = await box.execute('grep', { pattern: 'TODO' });
  assert.match(grep.content, /src\/a\.js:1/);
  assert.doesNotMatch(grep.content, /node_modules/);
  const list = await box.execute('list_files', { path: '.' });
  assert.match(list.content, /src\/a\.js/);
  assert.doesNotMatch(list.content, /node_modules/);
});

test('unifiedDiff marks additions and removals', () => {
  const diff = unifiedDiff('a\nb\nc', 'a\nB\nc', 'f.txt');
  assert.match(diff, /--- a\/f\.txt/);
  assert.match(diff, /-b/);
  assert.match(diff, /\+B/);
});

test('preview shows diff without writing', async () => {
  const ws = tempWorkspace();
  const box = new ToolBox({ workspace: ws });
  const preview = await box.preview('write', { path: 'new.txt', content: 'hi\n' });
  assert.equal(preview.kind, 'diff');
  assert.match(preview.diff, /\+hi/);
  assert.equal(fs.existsSync(path.join(ws, 'new.txt')), false);
});
