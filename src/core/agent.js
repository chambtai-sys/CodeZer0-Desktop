'use strict';
/**
 * CodeZer0 Desktop agent loop — pure Node, no Electron imports.
 * Talks to any OpenAI-compatible /chat/completions endpoint with tool calls.
 */
const fs = require('node:fs');
const path = require('node:path');
const { READ_ONLY_TOOLS, MUTATING_TOOLS } = require('./tools');

function buildSystemPrompt({ workspace, mode = 'build', projectContext = '' }) {
  const lines = [
    'You are CodeZer0, a minimal coding agent. You work in a workspace folder.',
    `Workspace: ${workspace}`,
    mode === 'plan'
      ? 'Mode: PLAN (read-only). Explore with read/grep/list_files and propose a plan. Do not attempt edits.'
      : 'Mode: BUILD. Use tools to inspect, edit and verify. Prefer edit over write for existing files.',
    'Keep answers concise. Show what you changed and how you verified it.',
  ];
  if (projectContext) lines.push('', 'Project context:', projectContext);
  return lines.join('\n');
}

function loadProjectContext(workspace) {
  for (const name of ['AGENTS.md', 'CODEZER0.md']) {
    try {
      const text = fs.readFileSync(path.join(workspace, name), 'utf8');
      if (text.trim()) return text.slice(0, 8000);
    } catch { /* not present */ }
  }
  return '';
}

/** Inline @path/to/file mentions (workspace-confined via the toolbox). */
async function expandMentions(prompt, toolbox) {
  const mentions = [...String(prompt).matchAll(/@([\w./\\-]+)/g)].map((m) => m[1]);
  let expanded = String(prompt);
  for (const mention of mentions) {
    try {
      const target = toolbox.resolvePath(mention);
      const text = fs.readFileSync(target, 'utf8');
      expanded += `\n\n--- @${mention} ---\n${text.slice(0, 12000)}`;
    } catch { /* not a file; leave the mention as-is */ }
  }
  return expanded;
}

/**
 * OpenAI-compatible client. Returns a model object with
 * complete({ messages, tools }) -> { content, toolCalls: [{id, name, args}] }.
 */
function createOpenAIClient({ baseUrl, apiKey, model, fetchImpl = globalThis.fetch }) {
  const base = String(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  return {
    model,
    async complete({ messages, tools }) {
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ model, messages, tools, tool_choice: 'auto' }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Provider error ${res.status}: ${body.slice(0, 400)}`);
      }
      const data = await res.json();
      const message = data.choices?.[0]?.message ?? {};
      const toolCalls = (message.tool_calls ?? []).map((tc) => {
        let args = {};
        try { args = JSON.parse(tc.function?.arguments || '{}'); } catch { args = {}; }
        return { id: tc.id || `call_${Math.random().toString(36).slice(2, 9)}`, name: tc.function?.name, args };
      });
      return { content: message.content ?? '', toolCalls };
    },
  };
}

class Agent {
  /**
   * callbacks: onMessage({role, content}), onToolCall({id,name,args,preview}),
   * onToolResult({id,name,content,diff}), onApprovalRequest({id,name,args,preview})
   *   -> Promise<boolean>. If no approval callback, mutating tools are denied
   *   (except sandbox full-access, which skips approvals).
   */
  constructor({ toolbox, model, mode = 'build', maxSteps = 25, callbacks = {}, history = [] }) {
    this.toolbox = toolbox;
    this.model = model;
    this.mode = mode;
    this.maxSteps = maxSteps;
    this.callbacks = callbacks;
    this.history = history;
  }

  async run(prompt) {
    const cb = this.callbacks;
    const system = buildSystemPrompt({
      workspace: this.toolbox.workspace,
      mode: this.mode,
      projectContext: loadProjectContext(this.toolbox.workspace),
    });
    const expanded = await expandMentions(prompt, this.toolbox);
    const messages = [
      { role: 'system', content: system },
      ...this.history,
      { role: 'user', content: expanded },
    ];
    cb.onMessage?.({ role: 'user', content: prompt });
    const tools = this.toolbox.definitions(this.mode);
    let finalText = '';

    for (let step = 0; step < this.maxSteps; step++) {
      const reply = await this.model.complete({ messages, tools });
      if (reply.content) {
        finalText = reply.content;
        cb.onMessage?.({ role: 'assistant', content: reply.content });
      }
      if (!reply.toolCalls?.length) {
        messages.push({ role: 'assistant', content: reply.content ?? '' });
        break;
      }
      messages.push({
        role: 'assistant',
        content: reply.content ?? '',
        tool_calls: reply.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
        })),
      });

      for (const call of reply.toolCalls) {
        const result = await this._executeCall(call);
        messages.push({ role: 'tool', tool_call_id: call.id, content: result.content });
      }
      if (step === this.maxSteps - 1) {
        finalText = finalText || `Stopped after ${this.maxSteps} steps.`;
        cb.onMessage?.({ role: 'assistant', content: finalText });
      }
    }

    this.history = messages.slice(1); // drop system prompt
    return { text: finalText, history: this.history };
  }

  async _executeCall(call) {
    const cb = this.callbacks;
    let preview = { kind: 'none' };
    try { preview = await this.toolbox.preview(call.name, call.args); } catch { /* preview is best-effort */ }
    cb.onToolCall?.({ id: call.id, name: call.name, args: call.args, preview });

    let result;
    if (this.mode === 'plan' && !READ_ONLY_TOOLS.has(call.name)) {
      result = { content: `Error: plan mode is read-only; ${call.name} is not available.` };
    } else if (MUTATING_TOOLS.has(call.name) && this.toolbox.sandbox !== 'full-access') {
      const approved = cb.onApprovalRequest
        ? await cb.onApprovalRequest({ id: call.id, name: call.name, args: call.args, preview })
        : false;
      result = approved
        ? await this.toolbox.execute(call.name, call.args)
        : { content: `Denied by user: ${call.name} was not approved.` };
    } else {
      result = await this.toolbox.execute(call.name, call.args);
    }
    cb.onToolResult?.({ id: call.id, name: call.name, content: result.content, diff: result.diff });
    return result;
  }
}

module.exports = { Agent, createOpenAIClient, buildSystemPrompt, loadProjectContext, expandMentions };
