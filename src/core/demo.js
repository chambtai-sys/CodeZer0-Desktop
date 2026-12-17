'use strict';
/**
 * Offline demo model: a scripted fake that exercises the real tools through
 * the real agent loop. No API key, no network. Mirrors the CLI demo.
 */

const HELLO_V1 = [
  '// Written by the CodeZer0 Desktop offline demo.',
  'console.log("hello, world — from CodeZer0 demo");',
  '',
].join('\n');

const HELLO_V2 = [
  '// Written by the CodeZer0 Desktop offline demo.',
  'function greet(name) {',
  '  return `hello, ${name} — from CodeZer0 demo`;',
  '}',
  '',
  'console.log(greet("world"));',
  '',
].join('\n');

class DemoModel {
  constructor({ mode = 'build' } = {}) {
    this.mode = mode;
    this.step = 0;
    this.model = 'codezer0-demo';
  }

  async complete() {
    const call = (name, args) => ({
      content: '',
      toolCalls: [{ id: `demo_${this.step}`, name, args }],
    });
    const done = (content) => ({ content, toolCalls: [] });
    const step = this.step++;

    if (this.mode === 'plan') {
      if (step === 0) return call('list_files', { path: '.' });
      if (step === 1) return call('grep', { pattern: 'TODO|FIXME', path: '.' });
      return done(
        'Demo plan (read-only): I listed the workspace and searched for TODO/FIXME. ' +
        'Switch to Build mode and run the demo again to watch me write, edit and run a file — ' +
        'or connect a real model in Settings.'
      );
    }

    switch (step) {
      case 0: return call('list_files', { path: '.' });
      case 1: return call('write', { path: 'codezer0-demo/hello.js', content: HELLO_V1 });
      case 2: return call('edit', {
        path: 'codezer0-demo/hello.js',
        old_text: 'console.log("hello, world — from CodeZer0 demo");',
        new_text: 'function greet(name) {\n  return `hello, ${name} — from CodeZer0 demo`;\n}\n\nconsole.log(greet("world"));',
      });
      case 3: return call('bash', { command: 'node codezer0-demo/hello.js' });
      default: return done(
        'Demo complete. I listed your workspace, wrote codezer0-demo/hello.js, ' +
        'edited it into a greet() function, and ran it — all through the real agent loop, ' +
        'with no API key. Connect a model in Settings to do this with real tasks. ' +
        `(Final file would be:\n${HELLO_V2})`
      );
    }
  }
}

module.exports = { DemoModel, HELLO_V1, HELLO_V2 };
