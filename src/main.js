const { app, BrowserWindow, ipcMain, dialog, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs/promises");
const fssync = require("fs");
const ai = require("./backends");
const git = require("./gitCommit");
const docxc = require("./docxConvert");
const comfy = require("./comfy");
const { buildImagePdf } = require("./pdfImage");
const research = require("./research");
const bookmemory = require("./bookmemory");

const configDir = path.join(app.getPath("userData"), "scrittoia-config");
const keysFile = path.join(configDir, "keys.enc");
const stateFile = path.join(configDir, "state.json");

let mainWindow;
let allowClose = false; // set true only after the renderer has confirmed it's safe to close

function ensureConfigDir() {
  if (!fssync.existsSync(configDir)) fssync.mkdirSync(configDir, { recursive: true });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1700,
    height: 950,
    title: "ScrittoIA",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  // Intercept the close request: the renderer is the one that knows
  // whether either pane has unsaved changes, so we ask it rather than
  // deciding here, and only actually close once it confirms.
  mainWindow.on("close", (e) => {
    if (allowClose) return;
    e.preventDefault();
    mainWindow.webContents.send("app:before-close");
  });
}

app.whenReady().then(() => {
  ensureConfigDir();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// ---------- File dialogs ----------
ipcMain.handle("dialog:openMarkdown", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openFile"],
    filters: [{ name: "Markdown", extensions: ["md", "txt"] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const filePath = res.filePaths[0];
  const content = await fs.readFile(filePath, "utf8");
  return { filePath, content };
});

ipcMain.handle("dialog:saveMarkdownAs", async (_e, content) => {
  const res = await dialog.showSaveDialog({
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  if (res.canceled || !res.filePath) return null;
  await fs.writeFile(res.filePath, content, "utf8");
  return res.filePath;
});

ipcMain.handle("dialog:importDocx", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openFile"],
    filters: [{ name: "Word document", extensions: ["docx"] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  try {
    const content = await docxc.docxToMarkdown(await fs.readFile(res.filePaths[0]));
    return { name: path.basename(res.filePaths[0]), content };
  } catch (e) {
    return { error: String(e.message || e) };
  }
});

ipcMain.handle("dialog:exportDocx", async (_e, markdown, suggestedName) => {
  const res = await dialog.showSaveDialog({
    defaultPath: (suggestedName || "manuscript").replace(/\.[^.]+$/, "") + ".docx",
    filters: [{ name: "Word document", extensions: ["docx"] }],
  });
  if (res.canceled || !res.filePath) return null;
  try {
    await fs.writeFile(res.filePath, await docxc.markdownToDocx(markdown));
    return { filePath: res.filePath };
  } catch (e) {
    return { error: String(e.message || e) };
  }
});

// ---------- cover generation (ComfyUI) ----------
const coverFile = path.join(configDir, "cover.json");

ipcMain.handle("pdf:save", async (_e, { dataUrl, wPx, hPx, wPt, hPt, name }) => {
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl || "");
  if (!m) return { ok: false, error: "Not a JPEG image." };
  const res = await dialog.showSaveDialog({
    defaultPath: `${name || "cover"}.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (res.canceled || !res.filePath) return null;
  await fs.writeFile(res.filePath, buildImagePdf(Buffer.from(m[1], "base64"), wPx, hPx, wPt, hPt));
  return { ok: true, filePath: res.filePath };
});

ipcMain.handle("cover:load", async () => {
  try { return JSON.parse(await fs.readFile(coverFile, "utf8")); } catch { return null; }
});
ipcMain.handle("cover:save", async (_e, data) => {
  try { await fs.writeFile(coverFile, JSON.stringify(data), "utf8"); return true; } catch { return false; }
});

// Separate back-cover picture (wrap mode), kept next to the cover settings.
const backPicNames = ["cover-back.png", "cover-back.jpg"];
ipcMain.handle("cover:backSave", async (_e, dataUrl) => {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || "");
  if (!m) return false;
  try {
    await fs.mkdir(configDir, { recursive: true });
    for (const n of backPicNames) { try { await fs.unlink(path.join(configDir, n)); } catch {} }
    await fs.writeFile(path.join(configDir, m[1] === "jpeg" ? "cover-back.jpg" : "cover-back.png"), Buffer.from(m[2], "base64"));
    return true;
  } catch { return false; }
});
ipcMain.handle("cover:backLoad", async () => {
  for (const n of backPicNames) {
    try { const buf = await fs.readFile(path.join(configDir, n)); return `data:image/${n.endsWith(".jpg") ? "jpeg" : "png"};base64,${buf.toString("base64")}`; } catch {}
  }
  return null;
});
ipcMain.handle("cover:backClear", async () => {
  for (const n of backPicNames) { try { await fs.unlink(path.join(configDir, n)); } catch {} }
  return true;
});

// Thumbnail gallery kept on disk so it survives closing the Cover window.
const galleryDir = path.join(configDir, "cover-gallery");
const GALLERY_MAX = 40;
const okId = (id) => /^[\w.-]+\.(png|jpg)$/.test(id || "");

ipcMain.handle("cover:galleryLoad", async () => {
  try {
    const names = (await fs.readdir(galleryDir)).filter(okId).sort();
    const out = [];
    for (const n of names) {
      const buf = await fs.readFile(path.join(galleryDir, n));
      out.push({ id: n, dataUrl: `data:image/${n.endsWith(".jpg") ? "jpeg" : "png"};base64,${buf.toString("base64")}` });
    }
    return out;
  } catch { return []; }
});
ipcMain.handle("cover:galleryAdd", async (_e, dataUrl) => {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || "");
  if (!m) return null;
  await fs.mkdir(galleryDir, { recursive: true });
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}.${m[1] === "jpeg" ? "jpg" : "png"}`;
  await fs.writeFile(path.join(galleryDir, id), Buffer.from(m[2], "base64"));
  try {
    const names = (await fs.readdir(galleryDir)).filter(okId).sort();
    for (const n of names.slice(0, Math.max(0, names.length - GALLERY_MAX))) await fs.unlink(path.join(galleryDir, n));
  } catch {}
  return id;
});
ipcMain.handle("cover:galleryRemove", async (_e, id) => {
  if (!okId(id)) return false;
  try { await fs.unlink(path.join(galleryDir, id)); return true; } catch { return false; }
});
ipcMain.handle("cover:galleryClear", async () => {
  try { for (const n of (await fs.readdir(galleryDir)).filter(okId)) await fs.unlink(path.join(galleryDir, n)); } catch {}
  return true;
});

ipcMain.handle("comfy:info", async (_e, url) => {
  try { return { ok: true, ...(await comfy.getInfo(url)) }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
});

ipcMain.handle("comfy:pickWorkflow", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openFile"],
    filters: [{ name: "ComfyUI API workflow", extensions: ["json"] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const text = await fs.readFile(res.filePaths[0], "utf8");
    comfy.validateApiWorkflow(JSON.parse(text));
    return { ok: true, name: path.basename(res.filePaths[0]), text };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle("comfy:generate", async (_e, { url, mode, params, workflowText }) => {
  try {
    let wf, warnings = [];
    if (params.initImageDataUrl) {
      params.initImage = await comfy.uploadImage(url, params.initImageDataUrl, "scrittoia_input");
      delete params.initImageDataUrl;
    }
    if (params.maskDataUrl) {
      if (mode === "custom") throw new Error("Masked edit uses the built-in workflow. Switch Workflow to Built-in.");
      params.maskImage = await comfy.uploadImage(url, params.maskDataUrl, "scrittoia_mask");
      delete params.maskDataUrl;
    }
    if (mode === "custom") {
      const parsed = JSON.parse(workflowText || "{}");
      comfy.validateApiWorkflow(parsed);
      ({ workflow: wf, warnings } = comfy.injectIntoWorkflow(parsed, params));
    } else {
      if (!params.checkpoint) throw new Error("Pick a checkpoint first (Connect to ComfyUI to load the list).");
      wf = comfy.buildBuiltinWorkflow(params);
    }
    const images = await comfy.runWorkflow(url, wf);
    return { ok: true, images, warnings };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle("comfy:upscale", async (_e, { url, params }) => {
  try {
    const image = await comfy.uploadImage(url, params.imageDataUrl, "scrittoia_upscale_in");
    const base = { image, model: params.model, targetW: params.targetW, targetH: params.targetH };
    const mp = (base.targetW * base.targetH) / 1e6;
    if (!(mp > 0) || mp > 60) throw new Error("That size is too large (over 60 megapixels). Choose a smaller factor.");
    let note = "";
    if (params.refine) {
      try {
        const images = await comfy.runWorkflow(url, comfy.buildUpscaleWorkflow({ ...base, refine: params.refine }), { timeoutMs: 40 * 60 * 1000 });
        return { ok: true, images, note };
      } catch (e) {
        const msg = String(e.message || e);
        if (/^Cancelled/.test(msg) || /Can't reach ComfyUI/.test(msg)) throw e;
        note = "The detail pass failed (" + msg.slice(0, 200) + "), so this is the plain upscale.";
      }
    }
    const images = await comfy.runWorkflow(url, comfy.buildUpscaleWorkflow(base), { timeoutMs: 20 * 60 * 1000 });
    return { ok: true, images, note };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle("comfy:interrupt", async (_e, url) => comfy.interrupt(url));

ipcMain.handle("image:save", async (_e, dataUrl, suggestedName) => {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || "");
  if (!m) return { ok: false, error: "Not an image." };
  const ext = m[1] === "jpeg" ? "jpg" : "png";
  const res = await dialog.showSaveDialog({
    defaultPath: `${suggestedName || "cover"}.${ext}`,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (res.canceled || !res.filePath) return null;
  await fs.writeFile(res.filePath, Buffer.from(m[2], "base64"));
  return { ok: true, filePath: res.filePath };
});

ipcMain.handle("file:save", async (_e, filePath, content) => {
  await fs.writeFile(filePath, content, "utf8");
  return true;
});

// Silent read by known path (no dialog) -- used to auto-restore both
// panes' documents on startup, and returns null instead of throwing if
// the file has since moved/been deleted, so the caller can degrade
// gracefully instead of erroring out on launch.
ipcMain.handle("file:read", async (_e, filePath) => {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
});

// ---------- Persistent app state (last file, lorebook, scene stage, provider) ----------
ipcMain.handle("state:load", async () => {
  try {
    const raw = await fs.readFile(stateFile, "utf8");
    return JSON.parse(raw);
  } catch {
    return {};
  }
});

ipcMain.handle("state:save", async (_e, state) => {
  await fs.writeFile(stateFile, JSON.stringify(state, null, 2), "utf8");
  return true;
});

// ---------- API keys, encrypted at rest via OS keychain (safeStorage) ----------
ipcMain.handle("keys:set", async (_e, provider, key) => {
  ensureConfigDir();
  let all = {};
  try {
    const raw = await fs.readFile(keysFile);
    all = JSON.parse(safeStorage.decryptString(raw));
  } catch {
    all = {};
  }
  all[provider] = key;
  const encrypted = safeStorage.encryptString(JSON.stringify(all));
  await fs.writeFile(keysFile, encrypted);
  return true;
});

ipcMain.handle("keys:getStatus", async () => {
  try {
    const raw = await fs.readFile(keysFile);
    const all = JSON.parse(safeStorage.decryptString(raw));
    const status = {};
    for (const k of Object.keys(all)) status[k] = true;
    return status;
  } catch {
    return {};
  }
});

ipcMain.handle("keys:get", async (_e, provider) => {
  try {
    const raw = await fs.readFile(keysFile);
    const all = JSON.parse(safeStorage.decryptString(raw));
    return all[provider] || null;
  } catch {
    return null;
  }
});

// ---------- AI generation, proxied through main to avoid renderer CORS
// issues with Ollama and to keep API keys out of the renderer entirely ----------
async function resolveApiKey(provider) {
  if (provider === "local") return null;
  try {
    const raw = await fs.readFile(keysFile);
    const all = JSON.parse(safeStorage.decryptString(raw));
    return all[provider] || null;
  } catch {
    return null;
  }
}

ipcMain.handle("ai:listModels", async (_e, provider, ollamaUrl) => {
  const apiKey = await resolveApiKey(provider);
  if (provider !== "local" && !apiKey) return { models: [], error: "no API key saved yet" };
  try {
    return { models: await ai.listModels(provider, apiKey, ollamaUrl), error: null };
  } catch (e) {
    return { models: [], error: String(e.message || e) };
  }
});

ipcMain.handle("ai:generate", async (_e, provider, opts) => {
  const apiKey = await resolveApiKey(provider);
  if (provider !== "local" && !apiKey) {
    throw new Error(`No API key set for ${provider}. Add it in the Model panel first.`);
  }
  return ai.generate(provider, opts, apiKey);
});

ipcMain.handle("ai:chat", async (_e, provider, opts) => {
  const apiKey = await resolveApiKey(provider);
  if (provider !== "local" && !apiKey) {
    throw new Error(`No API key set for ${provider}. Add it in the Model panel first.`);
  }
  return ai.chat(provider, opts, apiKey);
});

// ---------- research (web) and book memory (local search over the author\'s own text) ----------
bookmemory.setCacheFile(path.join(configDir, "bookmemory.json"));

ipcMain.handle("research:search", async (_e, { query, wiki, web, searxUrl }) => {
  try {
    const braveKey = web ? await resolveApiKey("brave") : null;
    return { ok: true, ...(await research.search(query, { wiki, web, braveKey, searxUrl })) };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle("research:read", async (_e, { items, query }) => {
  try { return { ok: true, ...(await research.read(items, query)) }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle("book:sync", async (_e, { docs, model, useEmbeddings }) => {
  try { return { ok: true, ...(await bookmemory.sync(docs || [], { model: model || undefined, useEmbeddings: useEmbeddings !== false })) }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle("book:query", async (_e, { query, k, maxChars, excludeTexts, model }) => {
  try { return { ok: true, ...(await bookmemory.query(query, { k, maxChars, excludeTexts, model: model || undefined })) }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle("book:status", async () => bookmemory.status());

// ---------- Git commit & push ----------
ipcMain.handle("dialog:selectFolder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
    title: "Select Project Folder (for Commit & Push)",
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("git:commitPush", async (_e, folderPath, message) => {
  let result = await git.commitAndPush(folderPath, message, false);

  if (result.status === "needs-init") {
    const choice = await dialog.showMessageBox(mainWindow, {
      type: "question",
      buttons: ["Initialize Git Repo", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: "This folder isn't a git repository yet.",
      detail: `${folderPath}\n\nInitialize one now?`,
    });
    if (choice.response !== 0) return { status: "cancelled" };
    result = await git.commitAndPush(folderPath, message, true);
  }

  return result;
});

ipcMain.handle("git:pull", async (_e, folderPath) => {
  return git.pull(folderPath);
});

ipcMain.on("app:confirm-close", () => {
  allowClose = true;
  mainWindow.close();
});
