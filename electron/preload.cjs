const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  call: (method, arg) => ipcRenderer.invoke('call', method, arg),
  setTheme: theme => ipcRenderer.invoke('window:theme', theme),
  onProgress: fn => {
    const handler = (e, data) => fn(data);
    ipcRenderer.on('progress', handler);
    return () => ipcRenderer.removeListener('progress', handler);
  },
  onUpdate: fn => {
    const handler = (e, data) => fn(data);
    ipcRenderer.on('update', handler);
    return () => ipcRenderer.removeListener('update', handler);
  },
});
