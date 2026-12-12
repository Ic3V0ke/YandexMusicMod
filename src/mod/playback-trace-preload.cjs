(() => {
  const { contextBridge, ipcRenderer } = require("electron");
  contextBridge.exposeInMainWorld("yavibePlaybackDiagnostics", {
    save: report => ipcRenderer.send("yandexMusicMod.playbackTrace", report),
  });
})();
