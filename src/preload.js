const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("scrittoia", {
  importDocx: () => ipcRenderer.invoke("dialog:importDocx"),
  exportDocx: (md, name) => ipcRenderer.invoke("dialog:exportDocx", md, name),
  openMarkdown: () => ipcRenderer.invoke("dialog:openMarkdown"),
  saveMarkdownAs: (content) => ipcRenderer.invoke("dialog:saveMarkdownAs", content),
  saveFile: (filePath, content) => ipcRenderer.invoke("file:save", filePath, content),
  readFile: (filePath) => ipcRenderer.invoke("file:read", filePath),

  loadState: () => ipcRenderer.invoke("state:load"),
  saveState: (state) => ipcRenderer.invoke("state:save", state),

  setApiKey: (provider, key) => ipcRenderer.invoke("keys:set", provider, key),
  listModels: (provider, ollamaUrl) => ipcRenderer.invoke("ai:listModels", provider, ollamaUrl),
  getKeyStatus: () => ipcRenderer.invoke("keys:getStatus"),
  getApiKey: (provider) => ipcRenderer.invoke("keys:get", provider),

  generate: (provider, opts) => ipcRenderer.invoke("ai:generate", provider, opts),
  chat: (provider, opts) => ipcRenderer.invoke("ai:chat", provider, opts),

  selectFolder: () => ipcRenderer.invoke("dialog:selectFolder"),
  commitPush: (folderPath, message) => ipcRenderer.invoke("git:commitPush", folderPath, message),
  pull: (folderPath) => ipcRenderer.invoke("git:pull", folderPath),

  onBeforeClose: (callback) => ipcRenderer.on("app:before-close", callback),
  confirmClose: () => ipcRenderer.send("app:confirm-close"),
});
