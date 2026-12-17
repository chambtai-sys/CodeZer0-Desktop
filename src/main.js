'use strict';
/** CodeZer0 Desktop — Electron main process. GUI shell around src/core. */
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { ToolBox } = require('./core/tools');
const { Agent, createOpenAIClient } = require('./core/agent');
const { DemoModel } = require('./core/demo');
const { SessionStore } = require('./core/sessions');
const { loadSettings, saveSettings, PROVIDER_PRESETS } = require('./core/config');

let mainWindow = null;
let settings = null;
let sessions = null;
let running = false;
const pendingApprovals = new Map(); // id -> resolve(boolean)

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0e14',
    title: 'CodeZer0 Desktop (alpha)',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function requestApproval(request) {
  return new Promise((resolve) => {
    pendingApprovals.set(request.id, resolve);
    send('approval:request', request);
  });
}

async function runPrompt({ prompt, workspace, mode, sandbox, demo }) {
  if (running) throw new Error('A run is already in progress.');
  if (!workspace || !fs.existsSync(workspace)) throw new Error('Choose a workspace folder first.');
  running = true;
  try {
    const toolbox = new ToolBox({ workspace, sandbox });
    const model = demo
      ? new DemoModel({ mode })
      : createOpenAIClient({ baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: settings.model });
    if (!demo && !settings.model) throw new Error('Set a model in Settings first.');

    const sessionId = await sessions.create({
      title: demo ? 'Offline demo' : prompt.slice(0, 60),
      workspace,
    });
    send('agent:event', { type: 'session', sessionId });

    const record = (entry) => sessions.append(sessionId, entry).catch(() => {});
    const agent = new Agent({
      toolbox,
      model,
      mode,
      maxSteps: settings.maxSteps,
      callbacks: {
        onMessage: (m) => {
          record({ type: 'message', role: m.role, content: m.content });
          send('agent:event', { type: 'message', ...m });
        },
        onToolCall: (c) => send('agent:event', { type: 'tool-call', ...c }),
        onToolResult: (r) => {
          record({ type: 'tool-result', name: r.name, content: r.content, diff: r.diff || '' });
          send('agent:event', { type: 'tool-result', ...r });
        },
        // The demo auto-approves its own scripted actions (it only touches
        // codezer0-demo/ inside the chosen workspace); real runs ask.
        onApprovalRequest: demo ? async () => true : (req) => requestApproval(req),
      },
    });

    const { text } = await agent.run(prompt);
    send('agent:event', { type: 'done', sessionId });
    return { ok: true, text, sessionId };
  } catch (err) {
    send('agent:event', { type: 'error', message: err.message });
    return { ok: false, error: err.message };
  } finally {
    running = false;
    for (const resolve of pendingApprovals.values()) resolve(false);
    pendingApprovals.clear();
  }
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    presets: PROVIDER_PRESETS,
    platform: process.platform,
  }));

  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', async (_e, next) => {
    settings = await saveSettings(settingsFile(), { ...settings, ...next });
    return settings;
  });

  ipcMain.handle('workspace:choose', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a workspace folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const workspace = result.filePaths[0];
    settings = await saveSettings(settingsFile(), { ...settings, lastWorkspace: workspace });
    return workspace;
  });

  ipcMain.handle('prompt:run', (_e, payload) => runPrompt(payload));

  ipcMain.handle('approval:respond', (_e, { id, approved }) => {
    const resolve = pendingApprovals.get(id);
    if (resolve) {
      pendingApprovals.delete(id);
      resolve(Boolean(approved));
    }
    return true;
  });

  ipcMain.handle('sessions:list', () => sessions.list());
  ipcMain.handle('sessions:load', async (_e, id) => sessions.load(id));
}

app.whenReady().then(() => {
  settings = loadSettings(settingsFile());
  sessions = new SessionStore(path.join(app.getPath('userData'), 'sessions'));
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
