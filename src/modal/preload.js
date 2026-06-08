'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('modal', {
  onShow: (cb) => ipcRenderer.on('modal:show', (_e, cfg) => cb(cfg)),
  choose: (id) => ipcRenderer.send('modal:choose', id),
});
