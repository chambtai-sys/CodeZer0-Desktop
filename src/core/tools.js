'use strict';
/**
 * CodeZer0 Desktop core tools — pure Node, no Electron imports.
 * Mirrors the CodeZer0 CLI tool semantics: read/write/edit/bash/grep/list_files,
 * confined to the workspace root unless sandbox is "full-access".
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const READ_ONLY_TOOLS = new Set(['read', 'grep', 'list_files']);
const MUTATING_TOOLS = new Set(['write', 'edit', 'bash']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '__pycache__', '.venv']);
const MAX_OUTPUT = 8000;

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'read',
      description: 'Read a text file with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path relative to the workspace root.' },
          offset: { type: 'integer', description: 'First line to show (1-based).', default: 1 },
          limit: { type: 'integer', description: 'Maximum lines to show.', default: 200 },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write',
      description: 'Create or overwrite a text file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit',
      description: 'Replace an exact, unique string in a file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_text: { type: 'string', description: 'Exact text to replace; must occur exactly once.' },
          new_text: { type: 'string' },
        },
        required: ['path', 'old_text', 'new_text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Run a shell command in the workspace root.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          timeout: { type: 'integer', description: 'Timeout in seconds.', default: 30 },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description: 'Search file contents with a regular expression.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          path: { type: 'string', description: 'File or directory to search.', default: '.' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files in a directory (recursive, capped).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', default: '.' },
        },
      },
    },
  },
];

function truncate(text, max = MAX_OUTPUT) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [truncated ${text.length - max} chars]`;
}

/** Simple unified diff (LCS over lines; falls back for very large inputs). */
function unifiedDiff(oldText, newText, filePath = 'file') {
  const a = oldText === '' ? [] : oldText.split('\n');
  const b = newText === '' ? [] : newText.split('\n');
  const header = [`--- a/${filePath}`, `+++ b/${filePath}`];
  if (a.length * b.length > 400000) {
    return [...header, ...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)].join('\n');
  }
  // LCS table
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines = [...header];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push(` ${a[i]}`); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { lines.push(`-${a[i]}`); i++; }
    else { lines.push(`+${b[j]}`); j++; }
  }
  while (i < a.length) lines.push(`-${a[i++]}`);
  while (j < b.length) lines.push(`+${b[j++]}`);
  return lines.join('\n');
}

class ToolBox {
  constructor({ workspace, sandbox = 'workspace-write' } = {}) {
    if (!workspace) throw new Error('ToolBox requires a workspace path');
    this.workspace = path.resolve(workspace);
    this.sandbox = sandbox;
  }

  definitions(mode = 'build') {
    if (mode === 'plan' || this.sandbox === 'read-only') {
      return TOOL_DEFINITIONS.filter((d) => READ_ONLY_TOOLS.has(d.function.name));
    }
    return TOOL_DEFINITIONS;
  }

  resolvePath(p) {
    const resolved = path.resolve(this.workspace, String(p ?? '.'));
    if (this.sandbox !== 'full-access') {
      const rel = path.relative(this.workspace, resolved);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Path escapes the workspace: ${p}`);
      }
    }
    return resolved;
  }

  /** Preview what a mutating call would do (diff or command), for approvals. */
  async preview(name, args = {}) {
    if (name === 'bash') return { kind: 'command', command: String(args.command ?? '') };
    if (name === 'write') {
      const target = this.resolvePath(args.path);
      let old = '';
      try { old = await fsp.readFile(target, 'utf8'); } catch { /* new file */ }
      return { kind: 'diff', path: args.path, diff: unifiedDiff(old, String(args.content ?? ''), args.path) };
    }
    if (name === 'edit') {
      const target = this.resolvePath(args.path);
      const old = await fsp.readFile(target, 'utf8');
      const updated = this._applyEdit(old, args);
      return { kind: 'diff', path: args.path, diff: unifiedDiff(old, updated, args.path) };
    }
    return { kind: 'none' };
  }

  _applyEdit(content, { old_text: oldText, new_text: newText }) {
    const first = content.indexOf(oldText);
    if (first === -1) throw new Error('old_text not found in file');
    if (content.indexOf(oldText, first + 1) !== -1) {
      throw new Error('old_text is not unique in file; include more context');
    }
    return content.slice(0, first) + newText + content.slice(first + oldText.length);
  }

  /** Execute a tool. Always resolves to { content, diff? }; errors are results. */
  async execute(name, args = {}) {
    try {
      if (this.sandbox === 'read-only' && MUTATING_TOOLS.has(name)) {
        return { content: `Error: sandbox is read-only; ${name} is not allowed.` };
      }
      switch (name) {
        case 'read': return { content: await this._read(args) };
        case 'write': return await this._write(args);
        case 'edit': return await this._edit(args);
        case 'bash': return { content: await this._bash(args) };
        case 'grep': return { content: await this._grep(args) };
        case 'list_files': return { content: await this._listFiles(args) };
        default: return { content: `Error: unknown tool "${name}".` };
      }
    } catch (err) {
      return { content: `Error: ${err.message}` };
    }
  }

  async _read({ path: p, offset = 1, limit = 200 }) {
    const target = this.resolvePath(p);
    const text = await fsp.readFile(target, 'utf8');
    const lines = text.split('\n');
    const start = Math.max(1, offset);
    const slice = lines.slice(start - 1, start - 1 + Math.max(1, limit));
    const numbered = slice.map((l, i) => `${String(start + i).padStart(5)}  ${l}`).join('\n');
    return truncate(numbered || '(empty file)');
  }

  async _write({ path: p, content }) {
    const target = this.resolvePath(p);
    let old = '';
    try { old = await fsp.readFile(target, 'utf8'); } catch { /* new file */ }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, String(content ?? ''), 'utf8');
    const diff = unifiedDiff(old, String(content ?? ''), p);
    return { content: `Wrote ${p} (${String(content ?? '').length} chars).`, diff };
  }

  async _edit(args) {
    const target = this.resolvePath(args.path);
    const old = await fsp.readFile(target, 'utf8');
    const updated = this._applyEdit(old, args);
    await fsp.writeFile(target, updated, 'utf8');
    return { content: `Edited ${args.path}.`, diff: unifiedDiff(old, updated, args.path) };
  }

  _bash({ command, timeout = 30 }) {
    const seconds = Math.min(Math.max(1, timeout), 300);
    return new Promise((resolve) => {
      const child = spawn(String(command), {
        cwd: this.workspace,
        shell: true,
        env: process.env,
        detached: process.platform !== 'win32',
      });
      let out = '';
      let killed = false;
      const timer = setTimeout(() => {
        killed = true;
        try {
          if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch { child.kill('SIGKILL'); }
      }, seconds * 1000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      child.on('error', (err) => { clearTimeout(timer); resolve(`Error: ${err.message}`); });
      child.on('close', (code) => {
        clearTimeout(timer);
        const status = killed ? `timed out after ${seconds}s` : `exit code ${code}`;
        resolve(truncate(`${out.trimEnd()}\n[${status}]`.trim()));
      });
    });
  }

  async _grep({ pattern, path: p = '.' }) {
    const target = this.resolvePath(p);
    const regex = new RegExp(pattern);
    const matches = [];
    const walk = async (entry) => {
      if (matches.length >= 100) return;
      const stat = await fsp.stat(entry).catch(() => null);
      if (!stat) return;
      if (stat.isDirectory()) {
        if (SKIP_DIRS.has(path.basename(entry))) return;
        for (const name of await fsp.readdir(entry)) await walk(path.join(entry, name));
      } else if (stat.size < 1024 * 1024) {
        const text = await fsp.readFile(entry, 'utf8').catch(() => '');
        text.split('\n').forEach((line, i) => {
          if (matches.length < 100 && regex.test(line)) {
            matches.push(`${path.relative(this.workspace, entry).split(path.sep).join('/')}:${i + 1}: ${line.trim()}`);
          }
        });
      }
    };
    await walk(target);
    return truncate(matches.length ? matches.join('\n') : 'No matches.');
  }

  async _listFiles({ path: p = '.' }) {
    const target = this.resolvePath(p);
    const out = [];
    const walk = async (entry, depth) => {
      if (out.length >= 200 || depth > 6) return;
      const entries = await fsp.readdir(entry, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (out.length >= 200) return;
        if (e.isDirectory() && SKIP_DIRS.has(e.name)) continue;
        const full = path.join(entry, e.name);
        out.push(path.relative(this.workspace, full).split(path.sep).join('/') + (e.isDirectory() ? '/' : ''));
        if (e.isDirectory()) await walk(full, depth + 1);
      }
    };
    const stat = await fsp.stat(target).catch(() => null);
    if (!stat) throw new Error(`No such path: ${p}`);
    if (!stat.isDirectory()) return p;
    await walk(target, 0);
    return out.length ? out.join('\n') : '(empty directory)';
  }
}

module.exports = { ToolBox, TOOL_DEFINITIONS, READ_ONLY_TOOLS, MUTATING_TOOLS, unifiedDiff, truncate };
