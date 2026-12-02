// @ts-nocheck

electron.contextBridge.exposeInMainWorld("yandexMusicMod", {
  getStorageValue: (key: string) => electron.ipcRenderer.invoke("yandexMusicMod.getStorageValue", key),
  setStorageValue: (key: string, value: any) => electron.ipcRenderer.send("yandexMusicMod.setStorageValue", key, value),
  onStorageChanged: (cb: Function) => {
    const listener = (_e, key, value) => cb(key, value);
    electron.ipcRenderer.on("yandexMusicMod.storageValueUpdated", listener);
    return () => electron.ipcRenderer.removeListener("yandexMusicMod.storageValueUpdated", listener);
  },
  downloadTrack: (downloadInfo: any, trackMeta: any, customDownloadPath?: string, options?: any) =>
    electron.ipcRenderer.invoke("yandexMusicMod.downloadTrack", downloadInfo, trackMeta, customDownloadPath, options),
  cancelDownloads: () => electron.ipcRenderer.invoke("yandexMusicMod.cancelDownloads"),
  readStatsBackup: () => electron.ipcRenderer.invoke("yandexMusicMod.readStatsBackup"),
  writeStatsBackup: (contents: string) => electron.ipcRenderer.send("yandexMusicMod.writeStatsBackup", contents),
  resetStatsBackup: () => electron.ipcRenderer.invoke("yandexMusicMod.resetStatsBackup"),
  trackExists: (trackMeta: any, customDownloadPath?: string) =>
    electron.ipcRenderer.invoke("yandexMusicMod.trackExists", trackMeta, customDownloadPath),
  openDownloadDirectory: () => electron.ipcRenderer.send("yandexMusicMod.openDownloadDirectory"),
  selectDownloadFolder: () => electron.ipcRenderer.invoke("yandexMusicMod.selectDownloadFolder"),
  openFolder: (folderPath: string) => electron.ipcRenderer.invoke("yandexMusicMod.openFolder", folderPath),
  axios: (config: any) => electron.ipcRenderer.invoke("yandexMusicMod.axios", config),
  decodeQrc: (hex: string) => electron.ipcRenderer.invoke("yandexMusicMod.decodeQrc", hex),
  downloadUpdate: (asset: any) => electron.ipcRenderer.invoke("yandexMusicMod.downloadUpdate", asset),
  installUpdate: (filePath: string) => electron.ipcRenderer.invoke("yandexMusicMod.installUpdate", filePath),
  openRelease: (url: string) => electron.ipcRenderer.invoke("yandexMusicMod.openRelease", url),
  onUpdateProgress: (cb: Function) => {
    const listener = (event, progress) => cb(event, progress);
    electron.ipcRenderer.on("yandexMusicMod.updateProgress", listener);
    return () => electron.ipcRenderer.removeListener("yandexMusicMod.updateProgress", listener);
  },
});

// Register Ctrl+Shift+I to open DevTools
electron.globalShortcut.register("CommandOrControl+Shift+I", () => {
  const focusedWindow = electron.BrowserWindow.getFocusedWindow();
  if (focusedWindow) {
    focusedWindow.webContents.toggleDevTools();
  }
});
