const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  platform: process.platform,
  isDesktop: true,
  appVersion: '0.1.0',
  checkFmStatus: () => ipcRenderer.invoke('fm:check-status'),
  syncLiveSquad: () => ipcRenderer.invoke('fm:sync-squad'),
  syncLiveTactic: () => ipcRenderer.invoke('fm:sync-tactic'),
  scoutGlobalTargets: (query) => ipcRenderer.invoke('fm:scout-targets', query),
  getAllDatabasePlayers: (query) => ipcRenderer.invoke('fm:get-all-database-players', query),
  startStreamingSync: (options) => ipcRenderer.invoke('fm:start-streaming-sync', options),
  onSyncProgress: (callback) => {
    const handler = (_event, progress) => callback(progress);
    ipcRenderer.on('fm:sync-progress', handler);
    return () => ipcRenderer.removeListener('fm:sync-progress', handler);
  },
});
