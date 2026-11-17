// Cover tool: step 1 artwork via local ComfyUI, step 2 title/author layout on a canvas.
(function () {
  const api = window.scrittoia;
  const $ = (s, r) => r.querySelector(s);
  const FONTS = ["Georgia", "Times New Roman", "Garamond", "Palatino Linotype", "Book Antiqua", "Cambria",
    "Baskerville", "Didot", "Impact", "Trebuchet MS", "Arial", "Verdana", "Segoe UI", "Courier New", "serif", "sans-serif"];
  const SIZES = [
    { label: "Kindle ebook 1600×2560", w: 1600, h: 2560 },
    { label: "KDP 6×9 in front, 1800×2700", w: 1800, h: 2700 },
    { label: "KDP 5.5×8.5 in front, 1650×2550", w: 1650, h: 2550 },
  ];
  const GEN_SIZES = ["832x1216", "768x1152", "1024x1536", "1024x1024", "640x960"];
  const NEG_BASE = "text, letters, words, watermark, signature, logo, blurry, low quality, deformed";

  const DEFAULTS = {
    url: "http://127.0.0.1:8188",
    mode: "builtin", checkpoint: "", sampler: "euler", scheduler: "normal",
    prompt: "dark gothic horror book cover art, a woman in silhouette standing before a great pyre at night, warm orange and amber firelight, stylized flames, cold alpine mountains behind, her shadow split in two, dramatic lighting, painterly, highly detailed, vertical composition, empty space at top and bottom for title",
    negative: "", genSize: "832x1216", steps: 28, cfg: 6.5, count: 2,
    layoutSize: 0, zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, blur: 0, sepia: 0, flip: false, i2i: false, denoise: 0.55, maskDenoise: 0.9, showMask: true, topShade: 0.55, botShade: 0.65,
    blocks: [
      { text: "AFTER HER", font: "Georgia", size: 13, y: 13, color: "#f4e6cf", spacing: 6, upper: true, shadow: true, bold: true },
      { text: "", font: "Georgia", size: 4.2, y: 25, color: "#e8c9a0", spacing: 3, upper: false, shadow: true, bold: false },
      { text: "A.C. SPADA", font: "Georgia", size: 7, y: 92, color: "#f4e6cf", spacing: 8, upper: true, shadow: true, bold: false },
    ],
  };

  let currentArtSrc = null, S = null, workflowText = "", workflowName = "", artImg = null, busy = false, gallery = [], saveTimer = null;

  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => api.coverSave && api.coverSave(S), 400); }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function wrapLines(ctx, text, maxW) {
    const out = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const t = line ? line + " " + word : word;
        if (line && ctx.measureText(t).width > maxW) { out.push(line); line = word; } else line = t;
      }
      out.push(line);
    }
    return out;
  }

  function drawArt(ctx, W, H) {
    if (!artImg) return;
    const base = Math.max(W / artImg.width, H / artImg.height) * S.zoom;
    const dw = artImg.width * base, dh = artImg.height * base;
    const dx = (W - dw) / 2 + (S.ox / 100) * W, dy = (H - dh) / 2 + (S.oy / 100) * H;
    ctx.save();
    ctx.filter = `brightness(${S.bright}%) contrast(${S.contrast}%) saturate(${S.sat}%) sepia(${S.sepia}%) blur(${(S.blur / 100) * W}px)`;
    if (S.flip) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(artImg, S.flip ? W - dx - dw : dx, dy, dw, dh);
    ctx.restore();
  }

  // Mask (cover coordinates, 1/4 resolution): white = area the AI may repaint
  let maskCv = null, maskMode = false;
  function ensureMask() {
    const sz = SIZES[S.layoutSize] || SIZES[0], w = Math.round(sz.w / 4), h = Math.round(sz.h / 4);
    if (!maskCv) { maskCv = document.createElement("canvas"); maskCv.width = w; maskCv.height = h; }
    else if (maskCv.width !== w || maskCv.height !== h) {
      const n = document.createElement("canvas"); n.width = w; n.height = h; n.getContext("2d").drawImage(maskCv, 0, 0, w, h); maskCv = n;
    }
    return maskCv;
  }
  function maskHasPixels() {
    if (!maskCv) return false;
    const d = maskCv.getContext("2d").getImageData(0, 0, maskCv.width, maskCv.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 20) return true;
    return false;
  }
  function drawMaskOverlay(ctx, W, H) {
    if (!maskCv) return;
    const t = document.createElement("canvas"); t.width = maskCv.width; t.height = maskCv.height;
    const c = t.getContext("2d"); c.drawImage(maskCv, 0, 0);
    c.globalCompositeOperation = "source-in"; c.fillStyle = "rgba(255,40,40,0.5)"; c.fillRect(0, 0, t.width, t.height);
    ctx.drawImage(t, 0, 0, W, H);
  }
  // Pictures for the AI, in the cover's own framing: art (with the adjustments) + black/white mask
  function bakeForAI(longSide) {
    const sz = SIZES[S.layoutSize] || SIZES[0], aspect = sz.w / sz.h;
    const area = longSide * longSide * 0.62;
    const w = Math.max(64, Math.round(Math.sqrt(area * aspect) / 8) * 8), h = Math.max(64, Math.round(Math.sqrt(area / aspect) / 8) * 8);
    const a = document.createElement("canvas"); a.width = w; a.height = h;
    const ac = a.getContext("2d"); ac.fillStyle = "#000"; ac.fillRect(0, 0, w, h); drawArt(ac, w, h);
    const m = document.createElement("canvas"); m.width = w; m.height = h;
    const mc = m.getContext("2d"); mc.fillStyle = "#000"; mc.fillRect(0, 0, w, h);
    mc.filter = `blur(${Math.max(1, Math.round(w / 150))}px)`; mc.drawImage(maskCv, 0, 0, w, h);
    return { w, h, art: a.toDataURL("image/png"), mask: m.toDataURL("image/png") };
  }

  // Draw the full cover at target resolution onto `canvas`.
  function render(canvas, forExport) {
    const sz = SIZES[S.layoutSize] || SIZES[0];
    canvas.width = sz.w; canvas.height = sz.h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#101010"; ctx.fillRect(0, 0, sz.w, sz.h);
    drawArt(ctx, sz.w, sz.h);
    const shade = (y0, y1, a, fromTop) => {
      if (a <= 0) return;
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, `rgba(0,0,0,${fromTop ? a : 0})`);
      g.addColorStop(1, `rgba(0,0,0,${fromTop ? 0 : a})`);
      ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), sz.w, Math.abs(y1 - y0));
    };
    shade(0, sz.h * 0.4, S.topShade, true);
    shade(sz.h * 0.72, sz.h, S.botShade, false);

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const b of S.blocks) {
      if (!b.text || !b.text.trim()) continue;
      const px = Math.round((b.size / 100) * sz.w);
      ctx.font = `${b.bold ? "bold " : ""}${px}px "${b.font}", serif`;
      try { ctx.letterSpacing = `${(b.spacing / 100) * px}px`; } catch {}
      const txt = b.upper ? b.text.toUpperCase() : b.text;
      const lines = wrapLines(ctx, txt, sz.w * 0.86);
      const lh = px * 1.15;
      let y = (b.y / 100) * sz.h - ((lines.length - 1) * lh) / 2;
      if (b.shadow) { ctx.shadowColor = "rgba(0,0,0,0.75)"; ctx.shadowBlur = px * 0.18; ctx.shadowOffsetY = px * 0.04; }
      else { ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
      ctx.fillStyle = b.color;
      // letterSpacing adds trailing space; nudge to keep optical centering
      const nudge = (() => { try { return (parseFloat(ctx.letterSpacing) || 0) / 2; } catch { return 0; } })();
      for (const ln of lines) { ctx.fillText(ln, sz.w / 2 + nudge, y); y += lh; }
    }
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0;
    if (!forExport && maskCv && (maskMode || S.showMask)) drawMaskOverlay(ctx, sz.w, sz.h);
  }

  function setStatus(root, msg, err) { const el = $("#cvStatus", root); el.textContent = msg || ""; el.className = "cv-status" + (err ? " err" : ""); }

  function loadArt(src, root) {
    return new Promise((res) => {
      const im = new Image();
      im.onload = () => { artImg = im; currentArtSrc = src; render($("#cvCanvas", root)); res(true); };
      im.onerror = () => { setStatus(root, "Could not load that image.", true); res(false); };
      im.src = src;
    });
  }

  function addGallery(root, dataUrl) {
    gallery.push(dataUrl);
    const g = $("#cvGallery", root);
    const im = document.createElement("img");
    im.src = dataUrl;
    im.title = "Use as cover art";
    im.addEventListener("click", () => {
      g.querySelectorAll("img").forEach((x) => x.classList.remove("sel"));
      im.classList.add("sel");
      loadArt(dataUrl, root);
    });
    g.appendChild(im);
    return im;
  }

  function blockHtml(b, i) {
    return `<div class="cv-textblock" data-i="${i}">
      <textarea data-k="text" rows="2" placeholder="Text (empty = hidden)">${esc(b.text)}</textarea>
      <div class="cv-row">
        <input data-k="font" list="cvFonts" value="${esc(b.font)}" title="Font (installed on this computer)">
        <input data-k="color" type="color" value="${b.color}">
      </div>
      <div class="cv-row">
        <label class="cv-small">Size %<input data-k="size" type="number" step="0.1" value="${b.size}"></label>
        <label class="cv-small">Y %<input data-k="y" type="number" step="0.5" value="${b.y}"></label>
        <label class="cv-small">Spacing<input data-k="spacing" type="number" step="0.5" value="${b.spacing}"></label>
      </div>
      <div class="cv-row">
        <label class="cv-check"><input data-k="upper" type="checkbox" ${b.upper ? "checked" : ""}>Uppercase</label>
        <label class="cv-check"><input data-k="bold" type="checkbox" ${b.bold ? "checked" : ""}>Bold</label>
        <label class="cv-check"><input data-k="shadow" type="checkbox" ${b.shadow ? "checked" : ""}>Shadow</label>
      </div></div>`;
  }

  async function open() {
    if (document.getElementById("cvOverlay")) return;
    const saved = api.coverLoad ? await api.coverLoad() : null;
    S = Object.assign({}, DEFAULTS, saved || {});
    S.blocks = (saved && Array.isArray(saved.blocks) && saved.blocks.length ? saved.blocks : DEFAULTS.blocks).map((b) => Object.assign({}, b));
    artImg = null; maskCv = null; maskMode = false; gallery = []; workflowText = ""; workflowName = "";

    const root = document.createElement("div");
    root.className = "modal-overlay"; root.id = "cvOverlay";
    root.innerHTML = `
    <div class="modal cv-modal">
      <h3>Book cover <span class="cv-small">— artwork from local ComfyUI, lettering added here</span></h3>
      <div class="cv-body">
        <div class="cv-col cv-left">
          <h4 style="margin-top:0">1 · Artwork (ComfyUI)</h4>
          <label class="modal-label">ComfyUI address</label>
          <div class="cv-row"><input id="cvUrl" value="${esc(S.url)}"><button id="cvConnect" style="flex:none">Connect</button></div>
          <div id="cvConn" class="cv-status"></div>
          <label class="modal-label">Workflow</label>
          <select id="cvMode"><option value="builtin">Built-in (checkpoint: SDXL / SD1.5 / FLUX-fp8)</option><option value="custom">Custom (my exported API workflow)</option></select>
          <div id="cvBuiltin">
            <label class="modal-label">Checkpoint</label><select id="cvCkpt"></select>
            <div class="cv-row"><div><label class="modal-label">Sampler</label><select id="cvSampler"></select></div>
            <div><label class="modal-label">Scheduler</label><select id="cvSched"></select></div></div>
          </div>
          <div id="cvCustom" style="display:none">
            <div class="cv-row"><button id="cvPick">Choose workflow .json…</button></div>
            <div id="cvWfName" class="cv-small"></div>
            <div class="cv-small">In ComfyUI use <b>Export (API)</b>. Prompt, seed and size are injected automatically; or write {{prompt}} / {{negative}} in a text field to choose where.</div>
          </div>
          <label class="modal-label">Prompt</label><textarea id="cvPrompt" rows="5">${esc(S.prompt)}</textarea>
          <label class="modal-label">Negative prompt <span class="cv-small">(text/watermark terms are added automatically)</span></label><textarea id="cvNeg" rows="2">${esc(S.negative)}</textarea>
          <div class="cv-row">
            <div style="flex:1.6"><label class="modal-label">Size</label><select id="cvGenSize">${GEN_SIZES.map((g) => `<option ${g === S.genSize ? "selected" : ""}>${g}</option>`).join("")}</select></div>
            <div><label class="modal-label">Steps</label><input id="cvSteps" type="number" value="${S.steps}"></div>
            <div><label class="modal-label">CFG</label><input id="cvCfg" type="number" step="0.5" value="${S.cfg}"></div>
            <div><label class="modal-label">Images</label><input id="cvCount" type="number" min="1" max="12" value="${S.count}"></div>
          </div>
          <label class="cv-check" style="margin-top:8px"><input id="cvI2I" type="checkbox" ${S.i2i ? "checked" : ""}>Edit my picture with AI (image-to-image, uses the picture on the cover)</label>
          <label class="cv-small">Change strength: <span id="cvDenVal">${S.denoise}</span> <span class="cv-small">(low = stay close to the picture, high = reinvent it)</span><input id="cvDen" type="range" min="0.1" max="0.95" step="0.05" value="${S.denoise}"></label>
          <div class="cv-row" style="margin-top:10px"><button id="cvGen">Generate</button><button id="cvCancel" disabled>Cancel</button><button id="cvLoadImg">Upload my picture…</button></div>
          <input type="file" id="cvFile" accept="image/*" style="display:none">
          <div id="cvStatus" class="cv-status"></div>
          <div id="cvGallery" class="cv-gallery"></div>

          <h4>Masked edit <span class="cv-small">(AI repaints only the area you paint)</span></h4>
          <div class="cv-row">
            <button id="cvMaskOn" class="toggle">Paint mask</button><button id="cvMaskErase" class="toggle">Eraser</button>
            <button id="cvMaskClear">Clear</button><button id="cvMaskInv">Invert</button>
          </div>
          <div class="cv-row">
            <label class="cv-small">Brush size<input id="cvBrush" type="range" min="1" max="30" step="1" value="8"></label>
            <label class="cv-small">Strength <span id="cvMDenVal">${S.maskDenoise}</span><input id="cvMDen" type="range" min="0.3" max="1" step="0.05" value="${S.maskDenoise}"></label>
          </div>
          <div class="cv-row"><button id="cvMaskGo">Edit masked area</button></div>
          <div class="cv-small">Paint red over what should change, describe the new content in the prompt above, press <b>Edit masked area</b>. Everything outside the red stays pixel-identical. The result replaces the cover picture (zoom/shift/adjustments are baked in). Any checkpoint works; an "inpainting" checkpoint is best.</div>

          <h4>2 · Layout</h4>
          <label class="modal-label">Cover size</label>
          <select id="cvLayout">${SIZES.map((z, i) => `<option value="${i}" ${i === S.layoutSize ? "selected" : ""}>${z.label}</option>`).join("")}</select>
          <div class="cv-row">
            <label class="cv-small">Zoom<input id="cvZoom" type="range" min="1" max="2.5" step="0.01" value="${S.zoom}"></label>
            <label class="cv-small">Shift X<input id="cvOx" type="range" min="-30" max="30" step="0.5" value="${S.ox}"></label>
            <label class="cv-small">Shift Y<input id="cvOy" type="range" min="-30" max="30" step="0.5" value="${S.oy}"></label>
          </div>
          <div class="cv-small">Tip: drag the cover to move the picture, mouse wheel to zoom, or drop an image file onto it.</div>
          <div class="cv-row">
            <label class="cv-small">Brightness<input id="cvBright" type="range" min="40" max="160" step="1" value="${S.bright}"></label>
            <label class="cv-small">Contrast<input id="cvContrast" type="range" min="40" max="180" step="1" value="${S.contrast}"></label>
            <label class="cv-small">Saturation<input id="cvSat" type="range" min="0" max="200" step="1" value="${S.sat}"></label>
          </div>
          <div class="cv-row">
            <label class="cv-small">Sepia<input id="cvSepia" type="range" min="0" max="100" step="1" value="${S.sepia}"></label>
            <label class="cv-small">Soften<input id="cvBlur" type="range" min="0" max="2" step="0.05" value="${S.blur}"></label>
            <label class="cv-check"><input id="cvFlip" type="checkbox" ${S.flip ? "checked" : ""}>Flip</label>
            <button id="cvReset" style="flex:none">Reset picture</button>
          </div>
          <div class="cv-row">
            <label class="cv-small">Top shade<input id="cvTop" type="range" min="0" max="1" step="0.05" value="${S.topShade}"></label>
            <label class="cv-small">Bottom shade<input id="cvBot" type="range" min="0" max="1" step="0.05" value="${S.botShade}"></label>
          </div>
          <div id="cvBlocks"></div>
          <datalist id="cvFonts">${FONTS.map((f) => `<option value="${f}">`).join("")}</datalist>
        </div>
        <div class="cv-col cv-right">
          <div class="cv-canvas-wrap"><canvas id="cvCanvas"></canvas></div>
          <div class="modal-buttons" style="width:100%">
            <span class="cv-small" style="flex:1;align-self:center">KDP: disclose AI-generated artwork when publishing.</span>
            <button id="cvPng">Export PNG</button><button id="cvJpg">Export JPEG</button><button id="cvClose">Close</button>
          </div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(root);
    const canvas = $("#cvCanvas", root);
    const redraw = () => { render(canvas); persist(); };

    function renderBlocks() {
      $("#cvBlocks", root).innerHTML = ["Title", "Subtitle / tagline", "Author"].map((n, i) => `<div class="cv-small" style="margin-top:8px">${n}</div>` + blockHtml(S.blocks[i], i)).join("");
    }
    renderBlocks();
    $("#cvBlocks", root).addEventListener("input", (e) => {
      const el = e.target, wrap = el.closest(".cv-textblock"); if (!wrap) return;
      const b = S.blocks[+wrap.dataset.i], k = el.dataset.k;
      b[k] = el.type === "checkbox" ? el.checked : el.type === "number" ? parseFloat(el.value) || 0 : el.value;
      redraw();
    });

    const bind = (id, key, num) => $("#" + id, root).addEventListener("input", (e) => { S[key] = num ? parseFloat(e.target.value) : e.target.value; redraw(); });
    $("#cvI2I", root).addEventListener("change", (e) => { S.i2i = e.target.checked; persist(); });
    $("#cvDen", root).addEventListener("input", (e) => { S.denoise = parseFloat(e.target.value); $("#cvDenVal", root).textContent = S.denoise; persist(); });
    bind("cvBright", "bright", 1); bind("cvContrast", "contrast", 1); bind("cvSat", "sat", 1); bind("cvSepia", "sepia", 1); bind("cvBlur", "blur", 1);
    $("#cvFlip", root).addEventListener("change", (e) => { S.flip = e.target.checked; redraw(); });
    $("#cvReset", root).addEventListener("click", () => {
      Object.assign(S, { zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, blur: 0, sepia: 0, flip: false });
      ["Zoom:zoom", "Ox:ox", "Oy:oy", "Bright:bright", "Contrast:contrast", "Sat:sat", "Blur:blur", "Sepia:sepia"].forEach((p) => { const [i, k] = p.split(":"); $("#cv" + i, root).value = S[k]; });
      $("#cvFlip", root).checked = false; redraw();
    });
    const maskBtn = $("#cvMaskOn", root), eraseBtn = $("#cvMaskErase", root);
    maskBtn.addEventListener("click", () => { maskMode = !maskMode; maskBtn.classList.toggle("active", maskMode); canvas.style.cursor = maskMode ? "crosshair" : ""; ensureMask(); render(canvas); });
    eraseBtn.addEventListener("click", () => { erase = !erase; eraseBtn.classList.toggle("active", erase); });
    $("#cvMaskClear", root).addEventListener("click", () => { ensureMask().getContext("2d").clearRect(0, 0, maskCv.width, maskCv.height); render(canvas); });
    $("#cvMaskInv", root).addEventListener("click", () => {
      const m = ensureMask(), c = m.getContext("2d"), t = document.createElement("canvas"); t.width = m.width; t.height = m.height;
      const tc = t.getContext("2d"); tc.fillStyle = "#fff"; tc.fillRect(0, 0, t.width, t.height); tc.globalCompositeOperation = "destination-out"; tc.drawImage(m, 0, 0);
      c.clearRect(0, 0, m.width, m.height); c.globalCompositeOperation = "source-over"; c.drawImage(t, 0, 0); render(canvas);
    });
    $("#cvMDen", root).addEventListener("input", (e) => { S.maskDenoise = parseFloat(e.target.value); $("#cvMDenVal", root).textContent = S.maskDenoise; persist(); });
    $("#cvMaskGo", root).addEventListener("click", async () => {
      if (busy) return;
      if (!artImg) { setStatus(root, "Upload a picture or generate one first.", true); return; }
      if (S.mode === "custom") { setStatus(root, "Masked edit uses the built-in workflow. Switch Workflow to Built-in.", true); return; }
      ensureMask();
      if (!maskHasPixels()) { setStatus(root, "Paint the area to change first (Paint mask).", true); return; }
      const baked = bakeForAI(Math.max(...S.genSize.split("x").map(Number)));
      const neg = [S.negative.trim(), NEG_BASE].filter(Boolean).join(", ");
      busy = true; $("#cvGen", root).disabled = true; $("#cvMaskGo", root).disabled = true; $("#cvCancel", root).disabled = false;
      setStatus(root, "Editing masked area…");
      const params = { checkpoint: S.checkpoint, prompt: S.prompt, negative: neg, width: baked.w, height: baked.h, seed: Math.floor(Math.random() * 1e15),
        steps: S.steps, cfg: S.cfg, sampler: S.sampler, scheduler: S.scheduler, initImageDataUrl: baked.art, maskDataUrl: baked.mask, denoise: S.maskDenoise };
      const r = await api.comfyGenerate({ url: S.url, mode: "builtin", params, workflowText: "" });
      busy = false; $("#cvGen", root).disabled = false; $("#cvMaskGo", root).disabled = false; $("#cvCancel", root).disabled = true;
      if (!r.ok) { setStatus(root, r.error, true); return; }
      Object.assign(S, { zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, blur: 0, sepia: 0, flip: false });
      ["Zoom:zoom", "Ox:ox", "Oy:oy", "Bright:bright", "Contrast:contrast", "Sat:sat", "Blur:blur", "Sepia:sepia"].forEach((q) => { const [i, k] = q.split(":"); $("#cv" + i, root).value = S[k]; });
      $("#cvFlip", root).checked = false;
      ensureMask().getContext("2d").clearRect(0, 0, maskCv.width, maskCv.height);
      const im = addGallery(root, r.images[0].dataUrl); im.click();
      setStatus(root, "Done — masked area repainted. Mask cleared; paint again to keep editing.");
    });
    // drag to move, wheel to zoom, drop a file
    let drag = null;
    let painting = false, erase = false, lastPt = null;
    const brushPx = () => parseFloat($("#cvBrush", root).value) * 1.0;
    function paintAt(e) {
      const m = ensureMask(), r = canvas.getBoundingClientRect(), c = m.getContext("2d");
      const x = ((e.clientX - r.left) / r.width) * m.width, y = ((e.clientY - r.top) / r.height) * m.height;
      c.lineCap = c.lineJoin = "round"; c.lineWidth = brushPx() * 2 * (m.width / 400);
      c.globalCompositeOperation = erase ? "destination-out" : "source-over"; c.strokeStyle = c.fillStyle = "#fff";
      c.beginPath(); c.moveTo(lastPt ? lastPt.x : x, lastPt ? lastPt.y : y); c.lineTo(x + 0.01, y); c.stroke();
      lastPt = { x, y }; render(canvas);
    }
    canvas.addEventListener("pointerdown", (e) => {
      if (maskMode) { painting = true; lastPt = null; canvas.setPointerCapture(e.pointerId); paintAt(e); return; }
      drag = { x: e.clientX, y: e.clientY, ox: S.ox, oy: S.oy }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => {
      if (painting) { paintAt(e); return; }
      if (!drag) return; const r = canvas.getBoundingClientRect();
      S.ox = Math.max(-30, Math.min(30, drag.ox + ((e.clientX - drag.x) / r.width) * 100));
      S.oy = Math.max(-30, Math.min(30, drag.oy + ((e.clientY - drag.y) / r.height) * 100));
      $("#cvOx", root).value = S.ox; $("#cvOy", root).value = S.oy; render(canvas);
    });
    canvas.addEventListener("pointerup", () => { painting = false; lastPt = null; if (drag) { drag = null; persist(); } });
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); S.zoom = Math.max(1, Math.min(2.5, S.zoom * (e.deltaY < 0 ? 1.05 : 0.95))); $("#cvZoom", root).value = S.zoom; redraw(); }, { passive: false });
    canvas.addEventListener("dragover", (e) => e.preventDefault());
    canvas.addEventListener("drop", (e) => {
      e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f || !/^image\//.test(f.type)) return;
      const rd = new FileReader(); rd.onload = () => addGallery(root, rd.result).click(); rd.readAsDataURL(f);
    });
    bind("cvZoom", "zoom", 1); bind("cvOx", "ox", 1); bind("cvOy", "oy", 1); bind("cvTop", "topShade", 1); bind("cvBot", "botShade", 1);
    bind("cvPrompt", "prompt"); bind("cvNeg", "negative"); bind("cvSteps", "steps", 1); bind("cvCfg", "cfg", 1); bind("cvCount", "count", 1);
    $("#cvGenSize", root).addEventListener("change", (e) => { S.genSize = e.target.value; persist(); });
    $("#cvLayout", root).addEventListener("change", (e) => { S.layoutSize = +e.target.value; redraw(); });
    $("#cvUrl", root).addEventListener("change", (e) => { S.url = e.target.value.trim(); persist(); });
    const modeSel = $("#cvMode", root); modeSel.value = S.mode;
    const showMode = () => { $("#cvBuiltin", root).style.display = S.mode === "builtin" ? "" : "none"; $("#cvCustom", root).style.display = S.mode === "custom" ? "" : "none"; };
    showMode();
    modeSel.addEventListener("change", () => { S.mode = modeSel.value; showMode(); persist(); });
    ["cvCkpt:checkpoint", "cvSampler:sampler", "cvSched:scheduler"].forEach((p) => { const [id, k] = p.split(":"); $("#" + id, root).addEventListener("change", (e) => { S[k] = e.target.value; persist(); }); });

    function fillSelect(id, list, cur, fallback) {
      const sel = $("#" + id, root);
      const items = list && list.length ? list : fallback ? [fallback] : [];
      sel.innerHTML = items.map((x) => `<option ${x === cur ? "selected" : ""}>${esc(x)}</option>`).join("");
      return items.includes(cur) ? cur : items[0] || "";
    }
    async function connect() {
      S.url = $("#cvUrl", root).value.trim();
      $("#cvConn", root).textContent = "Connecting…"; $("#cvConn", root).className = "cv-status";
      const r = await api.comfyInfo(S.url);
      if (!r.ok) { $("#cvConn", root).textContent = r.error; $("#cvConn", root).className = "cv-status err"; return; }
      $("#cvConn", root).textContent = `Connected${r.gpu ? " — " + r.gpu : ""}. ${r.checkpoints.length} checkpoint(s) found.`;
      S.checkpoint = fillSelect("cvCkpt", r.checkpoints, S.checkpoint);
      S.sampler = fillSelect("cvSampler", r.samplers, S.sampler, "euler");
      S.scheduler = fillSelect("cvSched", r.schedulers, S.scheduler, "normal");
      persist();
    }
    $("#cvConnect", root).addEventListener("click", connect);
    fillSelect("cvCkpt", S.checkpoint ? [S.checkpoint] : [], S.checkpoint);
    fillSelect("cvSampler", [S.sampler], S.sampler); fillSelect("cvSched", [S.scheduler], S.scheduler);
    connect();

    $("#cvPick", root).addEventListener("click", async () => {
      const r = await api.comfyPickWorkflow(); if (!r) return;
      if (!r.ok) { setStatus(root, r.error, true); return; }
      workflowText = r.text; workflowName = r.name; $("#cvWfName", root).textContent = "Loaded: " + r.name; setStatus(root, "");
    });

    $("#cvLoadImg", root).addEventListener("click", () => $("#cvFile", root).click());
    $("#cvFile", root).addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { const im = addGallery(root, rd.result); im.click(); };
      rd.readAsDataURL(f); e.target.value = "";
    });

    $("#cvCancel", root).addEventListener("click", () => { api.comfyInterrupt(S.url); setStatus(root, "Cancelling…"); });
    $("#cvGen", root).addEventListener("click", async () => {
      if (busy) return;
      if (S.mode === "custom" && !workflowText) { setStatus(root, "Choose a workflow .json first.", true); return; }
      const [w, h] = S.genSize.split("x").map(Number);
      if (S.i2i && !currentArtSrc) { setStatus(root, "Upload a picture (or click a thumbnail) first, or untick image-to-image.", true); return; }
      const neg = [S.negative.trim(), NEG_BASE].filter(Boolean).join(", ");
      busy = true; $("#cvGen", root).disabled = true; $("#cvCancel", root).disabled = false;
      const n = Math.max(1, Math.min(12, S.count | 0 || 1));
      let lastImg = null, done = 0;
      for (let i = 0; i < n; i++) {
        setStatus(root, `Generating ${i + 1}/${n}… (first run loads the model, which can take a minute)`);
        const seed = Math.floor(Math.random() * 1e15);
        const params = { checkpoint: S.checkpoint, prompt: S.prompt, negative: neg, width: w, height: h, seed, steps: S.steps, cfg: S.cfg, sampler: S.sampler, scheduler: S.scheduler };
        if (S.i2i) { params.initImageDataUrl = currentArtSrc; params.denoise = S.denoise; }
        const r = await api.comfyGenerate({ url: S.url, mode: S.mode, params, workflowText });
        if (!r.ok) { setStatus(root, r.error, true); break; }
        for (const img of r.images) lastImg = addGallery(root, img.dataUrl);
        done++;
        if (r.warnings && r.warnings.length) setStatus(root, "Note: " + r.warnings.join(" "));
      }
      busy = false; $("#cvGen", root).disabled = false; $("#cvCancel", root).disabled = true;
      if (lastImg) { lastImg.click(); if (done === n) setStatus(root, `Done — ${done} image(s). Click a thumbnail to use it.`); }
    });

    const exportAs = async (type) => {
      render(canvas, true);
      const url = canvas.toDataURL(type, 0.95);
      const title = (S.blocks[0].text || "cover").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "cover";
      render(canvas);
      const r = await api.saveImage(url, title + "_cover");
      if (r && r.ok) setStatus(root, "Saved: " + r.filePath); else if (r && r.error) setStatus(root, r.error, true);
    };
    $("#cvPng", root).addEventListener("click", () => exportAs("image/png"));
    $("#cvJpg", root).addEventListener("click", () => exportAs("image/jpeg"));
    $("#cvClose", root).addEventListener("click", () => { root.remove(); });
    root.addEventListener("mousedown", (e) => { if (e.target === root) root.remove(); });

    render(canvas);
  }

  window.ScrittoIACover = { open, _render: (c, s, img) => { S = s; artImg = img; render(c); } };
  const btn = document.getElementById("coverBtn");
  if (btn) btn.addEventListener("click", open);
})();
