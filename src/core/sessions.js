'use strict';
/** Append-only JSONL sessions, like the CodeZer0 CLI. Pure Node. */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

class SessionStore {
  constructor(dir) {
    this.dir = dir;
  }

  _file(id) {
    if (!/^[\w-]+$/.test(id)) throw new Error(`Invalid session id: ${id}`);
    return path.join(this.dir, `${id}.jsonl`);
  }

  async create({ title = 'New session', workspace = '' } = {}) {
    await fsp.mkdir(this.dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const id = `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
    await this.append(id, { type: 'meta', title, workspace, createdAt: new Date().toISOString() });
    return id;
  }

  async append(id, entry) {
    await fsp.mkdir(this.dir, { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    await fsp.appendFile(this._file(id), `${line}\n`, 'utf8');
  }

  async load(id) {
    let text;
    try {
      text = await fsp.readFile(this._file(id), 'utf8');
    } catch {
      return [];
    }
    const entries = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { entries.push(JSON.parse(line)); } catch { /* torn line: skip */ }
    }
    return entries;
  }

  async list() {
    let names = [];
    try { names = await fsp.readdir(this.dir); } catch { return []; }
    const sessions = [];
    for (const name of names.filter((n) => n.endsWith('.jsonl'))) {
      const id = name.slice(0, -'.jsonl'.length);
      const entries = await this.load(id);
      const meta = entries.find((e) => e.type === 'meta') ?? {};
      const firstUser = entries.find((e) => e.type === 'message' && e.role === 'user');
      sessions.push({
        id,
        title: meta.title || 'Session',
        workspace: meta.workspace || '',
        createdAt: meta.createdAt || '',
        preview: (firstUser?.content || '').slice(0, 80),
        messages: entries.filter((e) => e.type === 'message').length,
      });
    }
    return sessions.sort((a, b) => b.id.localeCompare(a.id));
  }
}

module.exports = { SessionStore };
