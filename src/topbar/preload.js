'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ltw', {
  onAccounts: (cb) => ipcRenderer.on('accounts', (_e, accounts) => cb(accounts)),
  onActiveChanged: (cb) => ipcRenderer.on('active-changed', (_e, id) => cb(id)),
  onUnreadChanged: (cb) => ipcRenderer.on('unread-changed', (_e, map) => cb(map)),
  onMaximized: (cb) => ipcRenderer.on('maximized', (_e, val) => cb(val)),
  onAutostart: (cb) => ipcRenderer.on('autostart', (_e, val) => cb(val)),
  openAccountMenu: (pos) => ipcRenderer.send('open-account-menu', pos),
  reloadActive: () => ipcRenderer.send('reload-active'),
  setAutostart: (on) => ipcRenderer.send('set-autostart', on),
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
});
