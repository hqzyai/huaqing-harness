'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('agentosSetup', {
  read: () => ipcRenderer.invoke('agentos:setup-read'),
  save: ({ entryUrl, trustedOrigins }) => ipcRenderer.invoke('agentos:setup-save', { entryUrl, trustedOrigins }),
})
