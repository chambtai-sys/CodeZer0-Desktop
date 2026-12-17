'use strict';
/** Narrow bridge between renderer and main. No Node access in the renderer. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codezer0', {
  appInfo: () => ipcRenderer.invoke('app:info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (next) => ipcRenderer.invoke('settings:set', next),
  chooseWorkspace: () => ipcRenderer.invoke('workspace:choose'),
  runPrompt: (payload) => ipcRenderer.invoke('prompt:run', payload),
  respondApproval: (id, approved) => ipcRenderer.invoke('approval:respond', { id, approved }),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  loadSession: (id) => ipcRenderer.invoke('sessions:load', id),
  onEvent: (handler) => ipcRenderer.on('agent:event', (_e, payload) => handler(payload)),
  onApproval: (handler) => ipcRenderer.on('approval:request', (_e, payload) => handler(payload)),
});
