const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("scrittoia", {
  importDocx: () => ipcRenderer.invoke("dialog:importDocx"),
  exportDocx: (md, name) => ipcRenderer.invoke("dialog:exportDocx", md, name),
  researchSearch: (req) => ipcRenderer.invoke("research:search", req),
  researchRead: (req) => ipcRenderer.invoke("research:read", req),
  bookSync: (req) => ipcRenderer.invoke("book:sync", req),
  bookQuery: (req) => ipcRenderer.invoke("book:query", req),
  bookStatus: () => ipcRenderer.invoke("book:status"),
  savePdf: (req) => ipcRenderer.invoke("pdf:save", req),
  coverLoad: () => ipcRenderer.invoke("cover:load"),
  coverSave: (data) => ipcRenderer.invoke("cover:save", data),
  coverGalleryLoad: () => ipcRenderer.invoke("cover:galleryLoad"),
  coverGalleryAdd: (d) => ipcRenderer.invoke("cover:galleryAdd", d),
  coverGalleryRemove: (id) => ipcRenderer.invoke("cover:galleryRemove", id),
  coverGalleryClear: () => ipcRenderer.invoke("cover:galleryClear"),
  comfyInfo: (url) => ipcRenderer.invoke("comfy:info", url),
  comfyPickWorkflow: () => ipcRenderer.invoke("comfy:pickWorkflow"),
  comfyGenerate: (req) => ipcRenderer.invoke("comfy:generate", req),
  coverBackSave: (d) => ipcRenderer.invoke("cover:backSave", d),
  coverBackLoad: () => ipcRenderer.invoke("cover:backLoad"),
  coverBackClear: () => ipcRenderer.invoke("cover:backClear"),
  comfyUpscale: (req) => ipcRenderer.invoke("comfy:upscale", req),
  comfyInterrupt: (url) => ipcRenderer.invoke("comfy:interrupt", url),
  saveImage: (dataUrl, name) => ipcRenderer.invoke("image:save", dataUrl, name),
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
