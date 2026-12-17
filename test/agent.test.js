'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ToolBox } = require('../src/core/tools');
const { Agent, createOpenAIClient } = require('../src/core/agent');
const { DemoModel } = require('../src/core/demo');

function tempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'codezer0-desktop-'));
}

test('agent loop executes tool calls then answers', async () => {
  const ws = tempWorkspace();
  fs.writeFileSync(path.join(ws, 'hello.txt'), 'hi there\n');
  const replies = [
    { content: '', toolCalls: [{ id: '1', name: 'read', args: { path: 'hello.txt' } }] },
    { content: 'The file says hi there.', toolCalls: [] },
  ];
  const model = { complete: async () => replies.shift() };
  const events = [];
  const agent = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model,
    callbacks: {
      onMessage: (m) => events.push(`msg:${m.role}`),
      onToolCall: (c) => events.push(`call:${c.name}`),
      onToolResult: (r) => events.push(`result:${r.name}`),
    },
  });
  const { text } = await agent.run('what does hello.txt say?');
  assert.equal(text, 'The file says hi there.');
  assert.deepEqual(events, ['msg:user', 'call:read', 'result:read', 'msg:assistant']);
});

test('plan mode filters tools and refuses mutations', async () => {
  const ws = tempWorkspace();
  let seenTools = null;
  const replies = [
    { content: '', toolCalls: [{ id: '1', name: 'write', args: { path: 'x.txt', content: 'x' } }] },
    { content: 'plan only', toolCalls: [] },
  ];
  const model = {
    complete: async ({ tools }) => {
      seenTools = tools.map((t) => t.function.name);
      return replies.shift();
    },
  };
  const agent = new Agent({ toolbox: new ToolBox({ workspace: ws }), model, mode: 'plan' });
  await agent.run('write a file');
  assert.deepEqual(seenTools.sort(), ['grep', 'list_files', 'read']);
  assert.equal(fs.existsSync(path.join(ws, 'x.txt')), false);
});

test('mutating tools need approval; denial is reported to the model', async () => {
  const ws = tempWorkspace();
  const replies = [
    { content: '', toolCalls: [{ id: '1', name: 'write', args: { path: 'x.txt', content: 'x' } }] },
    { content: 'understood', toolCalls: [] },
  ];
  const model = { complete: async () => replies.shift() };
  const denied = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model,
    callbacks: { onApprovalRequest: async () => false },
  });
  await denied.run('write x');
  assert.equal(fs.existsSync(path.join(ws, 'x.txt')), false);

  const replies2 = [
    { content: '', toolCalls: [{ id: '1', name: 'write', args: { path: 'x.txt', content: 'x' } }] },
    { content: 'done', toolCalls: [] },
  ];
  const approved = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model: { complete: async () => replies2.shift() },
    callbacks: { onApprovalRequest: async (req) => req.preview.kind === 'diff' },
  });
  await approved.run('write x');
  assert.equal(fs.readFileSync(path.join(ws, 'x.txt'), 'utf8'), 'x');
});

test('no approval callback means deny (except full-access)', async () => {
  const ws = tempWorkspace();
  const mk = () => {
    const replies = [
      { content: '', toolCalls: [{ id: '1', name: 'bash', args: { command: 'echo hi' } }] },
      { content: 'ok', toolCalls: [] },
    ];
    return { complete: async () => replies.shift() };
  };
  const results = [];
  const agent = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model: mk(),
    callbacks: { onToolResult: (r) => results.push(r.content) },
  });
  await agent.run('run echo');
  assert.match(results[0], /Denied by user/);
});

test('demo model drives real tools end-to-end (build)', async () => {
  const ws = tempWorkspace();
  const agent = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model: new DemoModel({ mode: 'build' }),
    callbacks: { onApprovalRequest: async () => true },
  });
  const { text } = await agent.run('show me');
  assert.match(text, /Demo complete/);
  const hello = fs.readFileSync(path.join(ws, 'codezer0-demo', 'hello.js'), 'utf8');
  assert.match(hello, /function greet/);
});

test('demo model stays read-only in plan mode', async () => {
  const ws = tempWorkspace();
  const agent = new Agent({
    toolbox: new ToolBox({ workspace: ws }),
    model: new DemoModel({ mode: 'plan' }),
    mode: 'plan',
  });
  const { text } = await agent.run('show me');
  assert.match(text, /read-only/);
  assert.equal(fs.existsSync(path.join(ws, 'codezer0-demo')), false);
});

test('OpenAI client parses tool calls and sends auth', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: '',
            tool_calls: [{ id: 'c1', function: { name: 'read', arguments: '{"path":"a.txt"}' } }],
          },
        }],
      }),
    };
  };
  const client = createOpenAIClient({
    baseUrl: 'https://example.test/v1/', apiKey: 'sk-test', model: 'm', fetchImpl,
  });
  const reply = await client.complete({ messages: [], tools: [] });
  assert.equal(seen.url, 'https://example.test/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-test');
  assert.deepEqual(reply.toolCalls, [{ id: 'c1', name: 'read', args: { path: 'a.txt' } }]);
});
