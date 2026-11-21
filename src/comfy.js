// ComfyUI client (runs in the main process, so no CORS problems).
// Talks to a ComfyUI server over its HTTP API: /system_stats, /object_info,
// /prompt, /history, /view, /interrupt.

const DEFAULT_URL = "http://127.0.0.1:8188";

function normalizeUrl(raw) {
  let u = (raw || DEFAULT_URL).trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(u)) u = "http://" + u;
  new URL(u); // throws on garbage
  return u;
}

async function cfetch(base, pathPart, init) {
  let res;
  try {
    res = await fetch(base + pathPart, init);
  } catch {
    throw new Error(
      `Can't reach ComfyUI at ${base}. Start ComfyUI and check the address (the port is shown in its console, usually 8188).`
    );
  }
  return res;
}

/** Uploads a data: URL image into ComfyUI's input folder; returns the stored file name. */
async function uploadImage(rawUrl, dataUrl, name) {
  const base = normalizeUrl(rawUrl);
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(dataUrl || "");
  if (!m) throw new Error("Not an image.");
  const ext = m[1].includes("jpeg") ? "jpg" : "png";
  const form = new FormData();
  form.append("image", new Blob([Buffer.from(m[2], "base64")], { type: m[1] }), (name || "scrittoia_input") + "." + ext);
  form.append("overwrite", "true");
  const res = await cfetch(base, "/upload/image", { method: "POST", body: form });
  if (!res.ok) throw new Error(`ComfyUI refused the image upload (${res.status}).`);
  const j = await res.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

/** Connection check plus the lists the UI needs (checkpoints, samplers...). */
async function getInfo(rawUrl) {
  const base = normalizeUrl(rawUrl);
  const stats = await cfetch(base, "/system_stats");
  if (!stats.ok) throw new Error(`ComfyUI answered ${stats.status} at ${base}.`);
  const sj = await stats.json().catch(() => ({}));
  const dev = (sj.devices || [])[0];
  const gpu = dev ? `${dev.name}${dev.vram_total ? ` (${Math.round(dev.vram_total / 1073741824)} GB)` : ""}` : "";

  const info = async (node) => {
    try {
      const r = await cfetch(base, `/object_info/${node}`);
      if (!r.ok) return null;
      return (await r.json())[node] || null;
    } catch {
      return null;
    }
  };
  const first = (n, field) => {
    const v = n?.input?.required?.[field];
    if (!Array.isArray(v)) return [];
    if (Array.isArray(v[0])) return v[0];                                  // older ComfyUI: [["a","b"], {...}]
    if (v[0] === "COMBO" && Array.isArray(v[1]?.options)) return v[1].options; // newer ComfyUI: ["COMBO", {options:[...]}]
    return [];
  };
  const [ckpt, ks, up] = await Promise.all([info("CheckpointLoaderSimple"), info("KSampler"), info("UpscaleModelLoader")]);
  return {
    upscalers: first(up, "model_name"),
    url: base,
    gpu,
    checkpoints: first(ckpt, "ckpt_name"),
    samplers: first(ks, "sampler_name"),
    schedulers: first(ks, "scheduler"),
  };
}

/** Standard text-to-image graph (API format) for single-file checkpoints
    (SDXL, SD 1.5, SD 3.5, all-in-one FLUX fp8 builds with cfg 1). */
function buildBuiltinWorkflow(p) {
  if (p.maskImage && p.initImage) return buildInpaintWorkflow(p);
  const wf = buildTxt2Img(p);
  if (p.initImage) {
    // image-to-image: load -> crop/scale to target size -> encode -> sampler with denoise < 1
    wf[8] = { class_type: "LoadImage", inputs: { image: p.initImage } };
    wf[9] = { class_type: "ImageScale", inputs: { image: ["8", 0], upscale_method: "lanczos", width: p.width, height: p.height, crop: "center" } };
    wf[10] = { class_type: "VAEEncode", inputs: { pixels: ["9", 0], vae: ["1", 2] } };
    delete wf[4];
    wf[5].inputs.latent_image = ["10", 0];
    wf[5].inputs.denoise = p.denoise ?? 0.55;
  }
  return wf;
}

/** Masked edit: only the white area of the mask is regenerated; everything
    else is copied back from the original pixels (no VAE degradation outside). */
function buildInpaintWorkflow(p) {
  const wf = buildTxt2Img(p);
  delete wf[4];
  wf[8] = { class_type: "LoadImage", inputs: { image: p.initImage } };
  wf[9] = { class_type: "LoadImageMask", inputs: { image: p.maskImage, channel: "red" } };
  wf[10] = { class_type: "GrowMask", inputs: { mask: ["9", 0], expand: p.grow ?? 6, tapered_corners: true } };
  wf[11] = { class_type: "VAEEncode", inputs: { pixels: ["8", 0], vae: ["1", 2] } };
  wf[12] = { class_type: "SetLatentNoiseMask", inputs: { samples: ["11", 0], mask: ["10", 0] } };
  wf[5].inputs.latent_image = ["12", 0];
  wf[5].inputs.denoise = p.denoise ?? 0.9;
  wf[13] = { class_type: "ImageCompositeMasked", inputs: { destination: ["8", 0], source: ["6", 0], x: 0, y: 0, resize_source: false, mask: ["10", 0] } };
  wf[7].inputs.images = ["13", 0];
  return wf;
}

function buildTxt2Img(p) {
  return {
    1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: p.checkpoint } },
    2: { class_type: "CLIPTextEncode", inputs: { text: p.prompt, clip: ["1", 1] } },
    3: { class_type: "CLIPTextEncode", inputs: { text: p.negative || "", clip: ["1", 1] } },
    4: { class_type: "EmptyLatentImage", inputs: { width: p.width, height: p.height, batch_size: 1 } },
    5: {
      class_type: "KSampler",
      inputs: {
        seed: p.seed,
        steps: p.steps ?? 30,
        cfg: p.cfg ?? 6.5,
        sampler_name: p.sampler || "dpmpp_2m",
        scheduler: p.scheduler || "karras",
        denoise: 1,
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
      },
    },
    6: { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    7: { class_type: "SaveImage", inputs: { filename_prefix: "ScrittoIA_cover", images: ["6", 0] } },
  };
}

/** Upscale graph: AI upscale model (usually x4) -> exact target size (Lanczos).
    With p.refine: the x4 result is brought to a working size, gently re-painted
    by the checkpoint at low denoise (adds real painterly detail, keeps the
    picture), then upscaled by the model again and fitted to the target size. */
function buildUpscaleWorkflow(p) {
  const tw = Math.round(p.targetW), th = Math.round(p.targetH);
  if (!(tw > 0 && th > 0)) throw new Error("Bad target size.");
  if (!p.model) throw new Error("Pick an upscale model first.");
  const wf = {
    1: { class_type: "LoadImage", inputs: { image: p.image } },
    2: { class_type: "UpscaleModelLoader", inputs: { model_name: p.model } },
    3: { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["1", 0] } },
  };
  let last = ["3", 0];
  const r = p.refine;
  if (r) {
    if (!r.checkpoint) throw new Error("Pick a checkpoint first (needed for the detail pass).");
    const rw = Math.max(8, Math.round(r.width / 8) * 8), rh = Math.max(8, Math.round(r.height / 8) * 8);
    wf[4] = { class_type: "ImageScale", inputs: { image: last, upscale_method: "lanczos", width: rw, height: rh, crop: "disabled" } };
    wf[5] = { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: r.checkpoint } };
    wf[6] = { class_type: "CLIPTextEncode", inputs: { text: r.prompt || "", clip: ["5", 1] } };
    wf[7] = { class_type: "CLIPTextEncode", inputs: { text: r.negative || "", clip: ["5", 1] } };
    wf[8] = { class_type: "VAEEncode", inputs: { pixels: ["4", 0], vae: ["5", 2] } };
    wf[9] = {
      class_type: "KSampler",
      inputs: {
        seed: r.seed, steps: r.steps ?? 24, cfg: r.cfg ?? 5.5, sampler_name: r.sampler || "euler", scheduler: r.scheduler || "normal",
        denoise: r.denoise ?? 0.25, model: ["5", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["8", 0],
      },
    };
    wf[10] = { class_type: "VAEDecode", inputs: { samples: ["9", 0], vae: ["5", 2] } };
    wf[11] = { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["10", 0] } };
    last = ["11", 0];
  }
  wf[20] = { class_type: "ImageScale", inputs: { image: last, upscale_method: "lanczos", width: tw, height: th, crop: "disabled" } };
  wf[21] = { class_type: "SaveImage", inputs: { filename_prefix: "ScrittoIA_upscale", images: ["20", 0] } };
  return wf;
}

const isLink = (v) => Array.isArray(v) && v.length === 2 && (typeof v[0] === "string" || typeof v[0] === "number");

/** Walks upstream from a link until it finds a node with a string "text"
    input (CLIPTextEncode and friends). Returns that node id or null. */
function findTextNode(wf, link) {
  const seen = new Set();
  const queue = [{ id: String(link[0]), depth: 0 }];
  while (queue.length) {
    const { id, depth } = queue.shift();
    if (seen.has(id) || depth > 8 || !wf[id]) continue;
    seen.add(id);
    const inputs = wf[id].inputs || {};
    if (typeof inputs.text === "string") return id;
    for (const v of Object.values(inputs)) if (isLink(v)) queue.push({ id: String(v[0]), depth: depth + 1 });
  }
  return null;
}

/** Puts prompt / negative / seed / size into a workflow exported from ComfyUI
    with "Save (API Format)". Returns { workflow, warnings }. */
function injectIntoWorkflow(source, { prompt, negative, seed, width, height, initImage, denoise }) {
  const wf = JSON.parse(JSON.stringify(source));
  const warnings = [];
  const nodes = Object.entries(wf).filter(([, n]) => n && typeof n === "object" && n.class_type);

  // 1) explicit placeholders win
  let placeholder = false;
  for (const [, n] of nodes) {
    for (const [k, v] of Object.entries(n.inputs || {})) {
      if (typeof v !== "string") continue;
      if (v.includes("{{prompt}}") || v.includes("{{negative}}")) {
        n.inputs[k] = v.replace(/\{\{prompt\}\}/g, prompt).replace(/\{\{negative\}\}/g, negative || "");
        placeholder = true;
      }
    }
  }

  // 2) seed and size, wherever they are
  for (const [, n] of nodes) {
    const inp = n.inputs || {};
    for (const key of ["seed", "noise_seed"]) if (typeof inp[key] === "number") inp[key] = seed;
    if (/^Empty.*Latent/i.test(n.class_type) && typeof inp.width === "number" && typeof inp.height === "number") {
      inp.width = width;
      inp.height = height;
    }
  }

  // 3) otherwise find the text nodes by following the sampler's connections
  if (!placeholder) {
    let pos = null, neg = null;
    for (const [, n] of nodes) {
      const inp = n.inputs || {};
      if (isLink(inp.positive) && !pos) pos = findTextNode(wf, inp.positive);
      if (isLink(inp.negative) && !neg) neg = findTextNode(wf, inp.negative);
      if (isLink(inp.guider) && !pos) {
        const g = wf[String(inp.guider[0])];
        const gi = g?.inputs || {};
        if (isLink(gi.positive)) pos = findTextNode(wf, gi.positive);
        else if (isLink(gi.conditioning)) pos = findTextNode(wf, gi.conditioning);
        if (isLink(gi.negative) && !neg) neg = findTextNode(wf, gi.negative);
      }
    }
    if (!pos) {
      const textNodes = nodes.filter(([, n]) => typeof n.inputs?.text === "string");
      if (textNodes.length === 1) pos = textNodes[0][0];
      else if (textNodes.length > 1) {
        pos = textNodes[0][0];
        warnings.push("Could not tell the positive prompt node from the negative one; used the first text node.");
      }
    }
    if (pos) wf[pos].inputs.text = prompt;
    else warnings.push("No text node found in the workflow: your prompt was not applied. Add {{prompt}} to the text of your prompt node.");
    if (neg && neg !== pos) wf[neg].inputs.text = negative || "";
  }

  if (initImage) {
    const loaders = nodes.filter(([, n]) => n.class_type === "LoadImage");
    if (!loaders.length) warnings.push("Your workflow has no LoadImage node, so your picture was not used.");
    else loaders[0][1].inputs.image = initImage;
    if (typeof denoise === "number") for (const [, n] of nodes) if (typeof n.inputs?.denoise === "number" && n.inputs.denoise < 1.0001) n.inputs.denoise = denoise;
  }

  if (!nodes.some(([, n]) => n.class_type === "SaveImage" || n.class_type === "PreviewImage")) {
    warnings.push("The workflow has no SaveImage node, so no picture will come back.");
  }
  return { workflow: wf, warnings };
}

function validateApiWorkflow(obj) {
  if (obj && Array.isArray(obj.nodes)) {
    throw new Error(
      "This is a ComfyUI project file, not an API workflow. In ComfyUI use 'Export (API)' or 'Save (API Format)' and open that file instead."
    );
  }
  const ok = obj && typeof obj === "object" && Object.values(obj).some((n) => n && typeof n === "object" && n.class_type);
  if (!ok) throw new Error("This file is not a ComfyUI API workflow.");
  return true;
}

let currentRun = null;

/** Queues the workflow and waits for the images. Returns [{name, dataUrl}]. */
async function runWorkflow(rawUrl, workflow, { timeoutMs = 20 * 60 * 1000 } = {}) {
  const base = normalizeUrl(rawUrl);
  const clientId = "scrittoia-" + Math.random().toString(36).slice(2);
  const res = await cfetch(base, "/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
  });
  if (!res.ok) {
    let detail = `ComfyUI rejected the workflow (${res.status}).`;
    try {
      const j = await res.json();
      if (j?.error?.message) detail = j.error.message;
      const ne = j?.node_errors && Object.values(j.node_errors)[0];
      const first = ne?.errors?.[0];
      if (first) detail += ` ${first.message || ""} ${first.details || ""}`.trimEnd();
    } catch {}
    throw new Error(detail);
  }
  const { prompt_id } = await res.json();
  const run = { base, promptId: prompt_id, cancelled: false };
  currentRun = run;

  const t0 = Date.now();
  try {
    while (Date.now() - t0 < timeoutMs) {
      if (run.cancelled) throw new Error("Cancelled.");
      const h = await cfetch(base, `/history/${prompt_id}`);
      if (h.ok) {
        const hist = (await h.json())[prompt_id];
        if (hist) {
          const status = hist.status?.status_str;
          if (status === "error") {
            const msg = (hist.status.messages || []).find((m) => m[0] === "execution_error");
            const d = msg?.[1] || {};
            throw new Error(`ComfyUI error${d.node_type ? ` in ${d.node_type}` : ""}: ${d.exception_message || "execution failed"}`.trim());
          }
          const files = [];
          for (const out of Object.values(hist.outputs || {})) {
            for (const im of out.images || []) files.push(im);
          }
          const finals = files.filter((f) => f.type === "output");
          const use = finals.length ? finals : files;
          if (use.length || status === "success") {
            if (!use.length) throw new Error("ComfyUI finished but returned no image. Does the workflow end in a SaveImage node?");
            const images = [];
            for (const f of use) {
              const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || "", type: f.type || "output" });
              const r = await cfetch(base, `/view?${q}`);
              if (!r.ok) throw new Error(`Could not fetch the image (${r.status}).`);
              const buf = Buffer.from(await r.arrayBuffer());
              const mime = /\.jpe?g$/i.test(f.filename) ? "image/jpeg" : /\.webp$/i.test(f.filename) ? "image/webp" : "image/png";
              images.push({ name: f.filename, dataUrl: `data:${mime};base64,${buf.toString("base64")}` });
            }
            return images;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("Timed out waiting for ComfyUI.");
  } finally {
    if (currentRun === run) currentRun = null;
  }
}

async function interrupt(rawUrl) {
  if (currentRun) currentRun.cancelled = true;
  try {
    const base = normalizeUrl(rawUrl || currentRun?.base);
    await fetch(base + "/interrupt", { method: "POST" });
  } catch {}
  return true;
}

module.exports = {
  DEFAULT_URL, normalizeUrl, getInfo, uploadImage, buildInpaintWorkflow, buildBuiltinWorkflow, injectIntoWorkflow,
  validateApiWorkflow, runWorkflow, interrupt, buildUpscaleWorkflow,
};
