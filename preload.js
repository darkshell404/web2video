const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  exportVideo: (data) => ipcRenderer.invoke("export-video", data),
  onProgress: (callback) => ipcRenderer.on("progress-frame", (event, percent) => callback(percent))
});