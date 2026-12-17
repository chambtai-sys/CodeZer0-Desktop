'use strict';
/* CodeZer0 Desktop renderer. Talks to main only via window.codezer0 (preload). */

const $ = (id) => document.getElementById(id);
const state = {
  settings: null,
  presets: [],
  workspace: '',
  mode: 'build',
  running: false,
  approvalQueue: [],
  toolCards: new Map(),
};

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function diffHtml(diff) {
  return String(diff ?? '').split('\n').map((line) => {
    const cls = line.startsWith('+') && !line.startsWith('+++') ? 'add'
      : line.startsWith('-') && !line.startsWith('---') ? 'del' : 'ctx';
    return `<span class="${cls}">${escapeHtml(line)}</span>`;
  }).join('\n');
}

function scrollDown() {
  const t = $('transcript');
  t.scrollTop = t.scrollHeight;
}

function clearWelcome() {
  document.querySelector('.welcome')?.remove();
}

function addMessage(role, content, extraClass = '') {
  clearWelcome();
  const el = document.createElement('div');
  el.className = `msg ${role} ${extraClass}`;
  el.innerHTML = `<div class="who">${role === 'user' ? 'You' : 'CodeZer0'}</div>${escapeHtml(content)}`;
  $('transcript').appendChild(el);
  scrollDown();
  return el;
}

function argsSummary(name, args = {}) {
  if (name === 'bash') return args.command ?? '';
  if (name === 'grep') return `/${args.pattern ?? ''}/ in ${args.path ?? '.'}`;
  return args.path ?? '.';
}

function addToolCard(call) {
  clearWelcome();
  const el = document.createElement('div');
  el.className = 'tool-card';
  let previewHtml = '';
  if (call.preview?.kind === 'diff') previewHtml = `<pre class="diff">${diffHtml(call.preview.diff)}</pre>`;
  if (call.preview?.kind === 'command') previewHtml = `<pre class="diff"><span class="ctx">$ ${escapeHtml(call.preview.command)}</span></pre>`;
  el.innerHTML = `
    <div class="tool-head">⚒ ${escapeHtml(call.name)} <span class="muted">${escapeHtml(argsSummary(call.name, call.args))}</span></div>
    <div class="tool-body">${previewHtml}<div class="tool-result muted">running…</div></div>`;
  $('transcript').appendChild(el);
  state.toolCards.set(call.id, el);
  scrollDown();
}

function completeToolCard(result) {
  const el = state.toolCards.get(result.id);
  if (!el) return;
  const body = el.querySelector('.tool-result');
  body.textContent = result.content ?? '';
  body.classList.remove('muted');
  if (result.diff && !el.querySelector('.diff')) {
    const pre = document.createElement('pre');
    pre.className = 'diff';
    pre.innerHTML = diffHtml(result.diff);
    el.querySelector('.tool-body').prepend(pre);
  }
  scrollDown();
}

function setRunning(running, label = '') {
  state.running = running;
  $('send').disabled = running;
  $('demo-btn').disabled = running;
  $('status-run').textContent = running ? label || 'running…' : '';
}

function updateStatus() {
  $('status-model').textContent = `model: ${state.settings?.model || '—'}`;
  $('status-mode').textContent = `mode: ${state.mode}`;
  $('status-workspace').textContent = `workspace: ${state.workspace || '—'}`;
  $('workspace-path').textContent = state.workspace || 'No folder chosen';
}

function setMode(mode) {
  state.mode = mode;
  $('mode-plan').classList.toggle('active', mode === 'plan');
  $('mode-build').classList.toggle('active', mode === 'build');
  updateStatus();
}

async function refreshSessions() {
  const sessions = await window.codezer0.listSessions();
  const list = $('sessions');
  list.innerHTML = '';
  for (const s of sessions.slice(0, 30)) {
    const li = document.createElement('li');
    li.innerHTML = `<div>${escapeHtml(s.title)}</div><div class="preview">${escapeHtml(s.preview || s.workspace || '')}</div>`;
    li.title = s.id;
    li.addEventListener('click', () => loadSession(s.id));
    list.appendChild(li);
  }
  if (!sessions.length) list.innerHTML = '<li class="preview">No sessions yet</li>';
}

async function loadSession(id) {
  const entries = await window.codezer0.loadSession(id);
  $('transcript').innerHTML = '';
  state.toolCards.clear();
  for (const entry of entries) {
    if (entry.type === 'message') addMessage(entry.role, entry.content);
    if (entry.type === 'tool-result') {
      const el = document.createElement('div');
      el.className = 'tool-card';
      el.innerHTML = `<div class="tool-head">⚒ ${escapeHtml(entry.name)}</div>
        <div class="tool-body">${entry.diff ? `<pre class="diff">${diffHtml(entry.diff)}</pre>` : ''}
        <div class="tool-result">${escapeHtml(entry.content)}</div></div>`;
      $('transcript').appendChild(el);
    }
  }
  scrollDown();
}

async function run(prompt, { demo = false } = {}) {
  if (state.running) return;
  if (!state.workspace) {
    addMessage('assistant', 'Choose a workspace folder first (left sidebar).', 'error');
    return;
  }
  setRunning(true, demo ? 'running offline demo…' : 'thinking…');
  try {
    await window.codezer0.runPrompt({
      prompt,
      workspace: state.workspace,
      mode: state.mode,
      sandbox: $('sandbox').value,
      demo,
    });
  } finally {
    setRunning(false);
    refreshSessions();
  }
}

/* Approval modal (queued, one at a time) */
function showNextApproval() {
  const req = state.approvalQueue[0];
  if (!req) {
    $('approval-modal').classList.add('hidden');
    return;
  }
  $('approval-title').textContent = `Approve ${req.name}?`;
  $('approval-summary').textContent = argsSummary(req.name, req.args);
  const body = $('approval-body');
  if (req.preview?.kind === 'diff') body.innerHTML = diffHtml(req.preview.diff);
  else if (req.preview?.kind === 'command') body.innerHTML = `<span class="ctx">$ ${escapeHtml(req.preview.command)}</span>`;
  else body.textContent = JSON.stringify(req.args, null, 2);
  $('approval-modal').classList.remove('hidden');
}

async function answerApproval(approved) {
  const req = state.approvalQueue.shift();
  if (req) await window.codezer0.respondApproval(req.id, approved);
  showNextApproval();
}

/* Settings modal */
function openSettings() {
  const s = state.settings;
  $('set-provider').value = s.provider;
  $('set-base-url').value = s.baseUrl;
  $('set-model').value = s.model;
  $('set-api-key').value = s.apiKey;
  $('set-max-steps').value = s.maxSteps;
  $('settings-modal').classList.remove('hidden');
}

async function saveSettings() {
  state.settings = await window.codezer0.setSettings({
    provider: $('set-provider').value,
    baseUrl: $('set-base-url').value.trim(),
    model: $('set-model').value.trim(),
    apiKey: $('set-api-key').value,
    maxSteps: Number($('set-max-steps').value) || 25,
  });
  $('settings-modal').classList.add('hidden');
  updateStatus();
}

async function init() {
  const info = await window.codezer0.appInfo();
  state.presets = info.presets;
  state.settings = await window.codezer0.getSettings();
  state.workspace = state.settings.lastWorkspace || '';
  setMode(state.settings.mode || 'build');
  $('sandbox').value = state.settings.sandbox || 'workspace-write';

  const providerSelect = $('set-provider');
  for (const preset of state.presets) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    providerSelect.appendChild(opt);
  }
  providerSelect.addEventListener('change', () => {
    const preset = state.presets.find((p) => p.id === providerSelect.value);
    if (preset && preset.id !== 'custom') {
      $('set-base-url').value = preset.baseUrl;
      $('set-model').value = preset.model;
    }
  });

  $('choose-workspace').addEventListener('click', async () => {
    const picked = await window.codezer0.chooseWorkspace();
    if (picked) {
      state.workspace = picked;
      updateStatus();
    }
  });
  $('mode-plan').addEventListener('click', () => setMode('plan'));
  $('mode-build').addEventListener('click', () => setMode('build'));
  $('demo-btn').addEventListener('click', () => run('Show me what you can do', { demo: true }));
  $('settings-btn').addEventListener('click', openSettings);
  $('settings-cancel').addEventListener('click', () => $('settings-modal').classList.add('hidden'));
  $('settings-save').addEventListener('click', saveSettings);
  $('approval-approve').addEventListener('click', () => answerApproval(true));
  $('approval-deny').addEventListener('click', () => answerApproval(false));

  const send = () => {
    const prompt = $('prompt').value.trim();
    if (!prompt) return;
    $('prompt').value = '';
    run(prompt);
  };
  $('send').addEventListener('click', send);
  $('prompt').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  window.codezer0.onEvent((event) => {
    if (event.type === 'message') addMessage(event.role, event.content);
    else if (event.type === 'tool-call') addToolCard(event);
    else if (event.type === 'tool-result') completeToolCard(event);
    else if (event.type === 'error') addMessage('assistant', `Error: ${event.message}`, 'error');
  });
  window.codezer0.onApproval((req) => {
    state.approvalQueue.push(req);
    if (state.approvalQueue.length === 1) showNextApproval();
  });

  updateStatus();
  refreshSessions();
}

init();
