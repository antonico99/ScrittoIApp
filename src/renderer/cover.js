// Cover tool: step 1 artwork via local ComfyUI, step 2 title/author layout on a canvas.
(function () {
  const api = window.scrittoia;
  const $ = (s, r) => r.querySelector(s);
  const FONTS = ["Cinzel", "Georgia", "Times New Roman", "Garamond", "Palatino Linotype", "Book Antiqua", "Cambria",
    "Baskerville", "Didot", "Impact", "Trebuchet MS", "Arial", "Verdana", "Segoe UI", "Courier New", "serif", "sans-serif"];
  const SIZES = [
    { label: "Kindle ebook 1600×2560", w: 1600, h: 2560 },
    { label: "KDP 6×9 in front, 1800×2700", w: 1800, h: 2700 },
    { label: "KDP 5.5×8.5 in front, 1650×2550", w: 1650, h: 2550 },
  ];
  const PAPER = { white: 0.002252, cream: 0.0025, premium: 0.002347 };
  const TRIMS = ["5 x 8", "5.25 x 8", "5.5 x 8.5", "6 x 9", "6.14 x 9.21", "7 x 10", "8.5 x 11"];
  const GEN_SIZES = ["832x1216", "768x1152", "1024x1536", "1024x1024", "640x960"];
  const NEG_BASE = "text, letters, words, watermark, signature, logo, blurry, low quality, deformed";

  const DEFAULTS = {
    url: "http://127.0.0.1:8188",
    mode: "builtin", checkpoint: "", sampler: "euler", scheduler: "normal",
    prompt: "dark gothic horror book cover art, a woman in silhouette standing before a great pyre at night, warm orange and amber firelight, stylized flames, cold alpine mountains behind, her shadow split in two, dramatic lighting, painterly, highly detailed, vertical composition, empty space at top and bottom for title",
    negative: "", genSize: "832x1216", steps: 28, cfg: 6.5, count: 2,
    layoutSize: 0, zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, blur: 0, sepia: 0, flip: false, i2i: false, denoise: 0.55, maskDenoise: 0.9, maskCrop: true, maskTries: 4, showMask: true, topShade: 0.55, botShade: 0.65, grain: 0,
    upscale: { model: "", factor: 3, refine: true, denoise: 0.25,
      prompt: "highly detailed dark gothic oil painting, fine brush strokes, intricate texture, sharp focus, rich shadows" },
    wrap: {
      on: false, trim: "6 x 9", pages: 300, paper: "white", backStyle: "solid", backColor: "#0b0b0b", spineColor: "#0b0b0b",
      tagline: "", blurb: "", footer: "", backFont: "Georgia", textColor: "#e8dcc6", tagSize: 4.2, blurbSize: 3.2, blurbY: 24,
      guides: true,
      backPic: { has: false, dark: 0.4, zoom: 1, ox: 0, oy: 0, blur: 0, bright: 100, warm: 0 },
    },
    blocks: [
      { text: "AFTER HER", font: "Georgia", size: 13, y: 13, color: "#f4e6cf", spacing: 6, upper: true, shadow: true, bold: true },
      { text: "", font: "Georgia", size: 4.2, y: 25, color: "#e8c9a0", spacing: 3, upper: false, shadow: true, bold: false },
      { text: "A.C. SPADA", font: "Georgia", size: 7, y: 92, color: "#f4e6cf", spacing: 8, upper: true, shadow: true, bold: false },
    ],
  };

  let backImg = null, currentArtSrc = null, S = null, workflowText = "", workflowName = "", artImg = null, busy = false, gallery = [], saveTimer = null;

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

  // Canvas geometry. Front-only: the canvas is the front cover. Wrap: KDP full cover at 300 DPI.
  function geom() {
    const w = S.wrap;
    if (!w || !w.on) {
      const sz = SIZES[S.layoutSize] || SIZES[0];
      const full = { x: 0, y: 0, w: sz.w, h: sz.h };
      return { wrap: false, W: sz.w, H: sz.h, art: full, front: full };
    }
    const DPI = 300, bleed = 0.125 * DPI;
    const [tw, th] = String(w.trim).split("x").map((v) => parseFloat(v));
    const spineIn = (w.pages || 0) * (PAPER[w.paper] || PAPER.white);
    const trimW = tw * DPI, trimH = th * DPI, spine = spineIn * DPI;
    const inW = 0.25 + 2 * tw + spineIn, inH = 0.25 + th;   // exact inches as KDP defines them
    const W = Math.round(inW * DPI), H = Math.round(inH * DPI), fx = bleed + trimW + spine;
    return {
      wrap: true, W, H, inW, inH, DPI, bleed, trimW, trimH, spine, spineIn, tw, th,
      back: { x: bleed, y: bleed, w: trimW, h: trimH },
      spineR: { x: bleed + trimW, y: 0, w: spine, h: H },
      front: { x: fx, y: bleed, w: trimW, h: trimH },
      art: { x: fx, y: 0, w: W - fx, h: H },
    };
  }

  function drawArt(ctx, W, H, R) {
    if (!artImg) return;
    if (R) { ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip(); ctx.translate(R.x, R.y); W = R.w; H = R.h; }
    const base = Math.max(W / artImg.width, H / artImg.height) * S.zoom;
    const dw = artImg.width * base, dh = artImg.height * base;
    const mxp = Math.max(0, (dw - W) / 2), myp = Math.max(0, (dh - H) / 2);   // the picture may never leave a gap at the edges
    const dx = (W - dw) / 2 + Math.max(-mxp, Math.min(mxp, (S.ox / 100) * W)), dy = (H - dh) / 2 + Math.max(-myp, Math.min(myp, (S.oy / 100) * H));
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.filter = `brightness(${S.bright}%) contrast(${S.contrast}%) saturate(${S.sat}%) sepia(${S.sepia}%) blur(${(S.blur / 100) * W}px)`;
    if (S.flip) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(artImg, S.flip ? W - dx - dw : dx, dy, dw, dh);
    ctx.restore();
    if (R) ctx.restore();
  }

  /** Largest shift (in % of the frame) that still keeps the picture covering the whole frame. */
  function shiftLimits() {
    if (!artImg) return { mx: 0, my: 0 };
    const ga = geom().art, base = Math.max(ga.w / artImg.width, ga.h / artImg.height) * S.zoom;
    return { mx: Math.max(0, ((artImg.width * base - ga.w) / 2 / ga.w) * 100), my: Math.max(0, ((artImg.height * base - ga.h) / 2 / ga.h) * 100) };
  }

  // Mask (cover coordinates, 1/4 resolution): white = area the AI may repaint
  let maskCv = null, maskMode = false;
  function ensureMask() {
    const ga = geom().art, w = Math.round(ga.w / 4), h = Math.round(ga.h / 4);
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
  function drawMaskOverlay(ctx, R) {
    if (!maskCv) return;
    const t = document.createElement("canvas"); t.width = maskCv.width; t.height = maskCv.height;
    const c = t.getContext("2d"); c.drawImage(maskCv, 0, 0);
    c.globalCompositeOperation = "source-in"; c.fillStyle = "rgba(255,40,40,0.5)"; c.fillRect(0, 0, t.width, t.height);
    ctx.drawImage(t, R.x, R.y, R.w, R.h);
  }
  // Pictures for the AI, in the cover's own framing: art (with the adjustments) + black/white mask
  function bakeForAI(longSide) {
    const ga = geom().art, aspect = ga.w / ga.h;
    const area = longSide * longSide * 0.62;
    const w = Math.max(64, Math.round(Math.sqrt(area * aspect) / 8) * 8), h = Math.max(64, Math.round(Math.sqrt(area / aspect) / 8) * 8);
    const a = document.createElement("canvas"); a.width = w; a.height = h;
    const ac = a.getContext("2d"); ac.fillStyle = "#000"; ac.fillRect(0, 0, w, h); drawArt(ac, w, h, { x: 0, y: 0, w, h });
    const m = document.createElement("canvas"); m.width = w; m.height = h;
    const mc = m.getContext("2d"); mc.fillStyle = "#000"; mc.fillRect(0, 0, w, h);
    mc.filter = `blur(${Math.max(1, Math.round(w / 150))}px)`; mc.drawImage(maskCv, 0, 0, w, h);
    return { w, h, art: a.toDataURL("image/png"), mask: m.toDataURL("image/png") };
  }

  /** "Only masked area": the picture is baked at its own resolution; the masked region (plus context) is cut out and
      scaled up to a size the model draws well, so small things like hands get full detail. */
  function bakeCrop(pixelBudget) {
    const ga = geom().art, aw = artImg.width, ah = artImg.height, aspect = ga.w / ga.h;
    let w = Math.round(Math.min(aw, aspect * ah) / S.zoom), h = Math.round(w / aspect);
    const cap = 4096; if (Math.max(w, h) > cap) { const f = cap / Math.max(w, h); w = Math.round(w * f); h = Math.round(h * f); }
    const a = document.createElement("canvas"); a.width = w; a.height = h;
    const ac = a.getContext("2d"); ac.fillStyle = "#000"; ac.fillRect(0, 0, w, h); drawArt(ac, w, h, { x: 0, y: 0, w, h });
    const m = document.createElement("canvas"); m.width = w; m.height = h;   // white strokes on transparent = compositing mask
    const mc = m.getContext("2d"); mc.filter = `blur(${Math.max(1, Math.round(w / 150))}px)`; mc.drawImage(maskCv, 0, 0, w, h);
    // bounding box of the painted area (mask canvas coordinates -> baked coordinates)
    const md = maskCv.getContext("2d").getImageData(0, 0, maskCv.width, maskCv.height).data;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < maskCv.height; y++) for (let x = 0; x < maskCv.width; x++) if (md[(y * maskCv.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const sx = w / maskCv.width, sy = h / maskCv.height;
    const bx0 = x0 * sx, by0 = y0 * sy, bw = (x1 - x0 + 1) * sx, bh = (y1 - y0 + 1) * sy;
    const pad = Math.max(bw, bh) * 0.7 + 24;
    let cw = Math.min(w, Math.max(192, bw + 2 * pad)), ch = Math.min(h, Math.max(192, bh + 2 * pad));
    const cx = Math.round(Math.max(0, Math.min(w - cw, bx0 + bw / 2 - cw / 2))), cy = Math.round(Math.max(0, Math.min(h - ch, by0 + bh / 2 - ch / 2)));
    cw = Math.round(cw); ch = Math.round(ch);
    const k = Math.min(5, Math.sqrt(pixelBudget / (cw * ch)));
    const rw = Math.max(64, Math.round((cw * k) / 8) * 8), rh = Math.max(64, Math.round((ch * k) / 8) * 8);
    const ca = document.createElement("canvas"); ca.width = rw; ca.height = rh; ca.getContext("2d").drawImage(a, cx, cy, cw, ch, 0, 0, rw, rh);
    const cm = document.createElement("canvas"); cm.width = rw; cm.height = rh;
    const cmc = cm.getContext("2d"); cmc.fillStyle = "#000"; cmc.fillRect(0, 0, rw, rh); cmc.drawImage(m, cx, cy, cw, ch, 0, 0, rw, rh);
    return { rw, rh, art: ca.toDataURL("image/png"), mask: cm.toDataURL("image/png"), base: a, alpha: m, rect: { x: cx, y: cy, w: cw, h: ch }, zoomFactor: k };
  }
  /** Pastes the AI's result back into the full-resolution picture, only inside the (feathered) mask. */
  function pasteCrop(job, resultUrl) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => {
        const out = document.createElement("canvas"); out.width = job.base.width; out.height = job.base.height;
        out.getContext("2d").drawImage(job.base, 0, 0);
        const r = job.rect, t = document.createElement("canvas"); t.width = r.w; t.height = r.h;
        const tc = t.getContext("2d"); tc.drawImage(im, 0, 0, r.w, r.h);
        tc.globalCompositeOperation = "destination-in"; tc.drawImage(job.alpha, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        out.getContext("2d").drawImage(t, r.x, r.y);
        res(out.toDataURL("image/png"));
      };
      im.onerror = () => rej(new Error("Could not read the AI result."));
      im.src = resultUrl;
    });
  }

  function paintBackSpine(ctx, g) {
    const w = S.wrap;
    ctx.fillStyle = w.backColor; ctx.fillRect(0, 0, g.art.x, g.H);
    if (w.backStyle === "art" && artImg) {
      const R = { x: 0, y: 0, w: g.bleed + g.trimW, h: g.H };
      ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
      const base = Math.max(R.w / artImg.width, R.h / artImg.height) * 1.25;
      const dw = artImg.width * base, dh = artImg.height * base;
      ctx.filter = `blur(${Math.round(g.W * 0.01)}px) brightness(40%) saturate(80%)`;
      ctx.drawImage(artImg, (R.w - dw) / 2, (R.h - dh) / 2, dw, dh);
      ctx.restore();
    }
    if (w.backStyle === "picture" && backImg) {
      const bp = w.backPic, R = { x: 0, y: 0, w: g.bleed + g.trimW, h: g.H };
      ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
      const base = Math.max(R.w / backImg.width, R.h / backImg.height) * Math.max(1, bp.zoom);
      const dw = backImg.width * base, dh = backImg.height * base, mx = (dw - R.w) / 2, my = (dh - R.h) / 2;
      const dx = (R.w - dw) / 2 + Math.max(-mx, Math.min(mx, (bp.ox / 100) * R.w)), dy = (R.h - dh) / 2 + Math.max(-my, Math.min(my, (bp.oy / 100) * R.h));
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      const f = [];
      if (bp.blur > 0) f.push(`blur(${Math.round((bp.blur / 100) * R.w)}px)`);
      if ((bp.bright ?? 100) !== 100) f.push(`brightness(${bp.bright}%)`);
      if (bp.warm > 0) f.push(`sepia(${bp.warm * 0.6}%)`, `saturate(${100 + bp.warm * 0.4}%)`);   // warmer: brown-gold tint
      if (bp.warm < 0) f.push(`saturate(${Math.max(0, 100 + bp.warm)}%)`);                        // cooler: toward neutral grey
      ctx.filter = f.length ? f.join(" ") : "none";
      ctx.drawImage(backImg, dx, dy, dw, dh);
      ctx.filter = "none";
      if (bp.warm < 0) { ctx.globalCompositeOperation = "soft-light"; ctx.fillStyle = `rgba(70,110,170,${Math.min(0.6, -bp.warm / 100 * 0.6)})`; ctx.fillRect(R.x, R.y, R.w, R.h); ctx.globalCompositeOperation = "source-over"; }
      if (bp.dark > 0) { ctx.fillStyle = `rgba(0,0,0,${bp.dark})`; ctx.fillRect(R.x, R.y, R.w, R.h); }   // keeps the blurb readable
      ctx.restore();
    }
    ctx.fillStyle = w.spineColor; ctx.fillRect(g.spineR.x, 0, g.spineR.w, g.H);
  }

  function drawBackText(ctx, g) {
    const w = S.wrap, b = g.back, safe = Math.round(0.25 * g.DPI);
    ctx.save(); ctx.textBaseline = "middle"; ctx.fillStyle = w.textColor; ctx.shadowColor = "transparent";
    try { ctx.letterSpacing = "0px"; } catch {}
    if (w.tagline && w.tagline.trim()) {
      const px = Math.round((w.tagSize / 100) * b.w);
      ctx.font = `italic ${px}px "${w.backFont}", serif`; ctx.textAlign = "center";
      const lines = wrapLines(ctx, w.tagline, b.w - 2 * safe - 60), lh = px * 1.25;
      let y = b.y + safe + px; for (const ln of lines) { ctx.fillText(ln, b.x + b.w / 2, y); y += lh; }
    }
    if (w.blurb && w.blurb.trim()) {
      const px = Math.round((w.blurbSize / 100) * b.w);
      ctx.font = `${px}px "${w.backFont}", serif`; ctx.textAlign = "left";
      const maxW = b.w - 2 * (safe + 40), lh = px * 1.5;
      const lines = wrapLines(ctx, w.blurb, maxW);
      let y = b.y + (w.blurbY / 100) * b.h;
      for (const ln of lines) { ctx.fillText(ln, b.x + safe + 40, y); y += ln === "" ? lh * 0.6 : lh; }
    }
    if (w.footer && w.footer.trim()) {
      const px = Math.round(0.02 * b.w);
      ctx.font = `${px}px "${w.backFont}", serif`; ctx.textAlign = "left";
      const maxW = b.w - 600 - 3 * safe, lh = px * 1.4;
      const lines = wrapLines(ctx, w.footer, maxW);
      let y = b.y + b.h - safe - (lines.length - 0.5) * lh;
      for (const ln of lines) { ctx.fillText(ln, b.x + safe + 40, y); y += lh; }
    }
    ctx.restore();
  }

  function drawSpineText(ctx, g) {
    if ((S.wrap.pages || 0) < 79) return;
    const t = S.blocks[0], a = S.blocks[2];
    const px = Math.max(10, Math.round(Math.min(g.spineR.w * 0.5, g.trimH * 0.06)));
    ctx.save();
    ctx.translate(g.spineR.x + g.spineR.w / 2, g.H / 2); ctx.rotate(Math.PI / 2);
    ctx.textBaseline = "middle"; ctx.shadowColor = "transparent";
    try { ctx.letterSpacing = `${Math.round(px * 0.08)}px`; } catch {}
    const top = -g.H / 2 + g.bleed + g.trimH * 0.05, bottom = g.H / 2 - g.bleed - g.trimH * 0.05;
    if (t.text && t.text.trim()) { ctx.font = `bold ${px}px "${t.font}", serif`; ctx.fillStyle = t.color; ctx.textAlign = "left"; ctx.fillText(t.text.toUpperCase(), top, 0); }
    if (a.text && a.text.trim()) { ctx.font = `${Math.round(px * 0.8)}px "${a.font}", serif`; ctx.fillStyle = a.color; ctx.textAlign = "right"; ctx.fillText(a.text.toUpperCase(), bottom, 0); }
    ctx.restore();
  }

  function drawGuides(ctx, g) {
    const u = Math.max(2, Math.round(g.W / 1400)), safe = Math.round(0.25 * g.DPI);
    ctx.save(); ctx.lineWidth = u;
    ctx.strokeStyle = "rgba(0,220,255,.9)"; ctx.setLineDash([]);
    ctx.strokeRect(g.bleed, g.bleed, g.W - 2 * g.bleed, g.H - 2 * g.bleed);               // trim
    ctx.strokeStyle = "rgba(255,0,200,.9)";
    ctx.beginPath(); ctx.moveTo(g.spineR.x, 0); ctx.lineTo(g.spineR.x, g.H); ctx.moveTo(g.spineR.x + g.spineR.w, 0); ctx.lineTo(g.spineR.x + g.spineR.w, g.H); ctx.stroke();
    ctx.strokeStyle = "rgba(80,255,120,.9)"; ctx.setLineDash([u * 5, u * 4]);
    for (const r of [g.back, g.front]) ctx.strokeRect(r.x + safe, r.y + safe, r.w - 2 * safe, r.h - 2 * safe);   // safe zone
    ctx.strokeStyle = "rgba(255,255,255,.95)";
    const bw = 2 * g.DPI, bh = Math.round(1.2 * g.DPI);
    ctx.strokeRect(g.back.x + g.back.w - safe - bw, g.back.y + g.back.h - safe - bh, bw, bh);   // barcode area
    ctx.setLineDash([]); ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.font = `${Math.round(g.W / 130)}px sans-serif`; ctx.textAlign = "center";
    ctx.fillText("barcode area", g.back.x + g.back.w - safe - bw / 2, g.back.y + g.back.h - safe - bh / 2);
    ctx.restore();
  }

  // Draw the full cover at target resolution onto `canvas`.
  // Film grain: fixed (seeded) fine noise laid over the picture before the lettering, so exports are repeatable.
  let grainTile = null;
  function grainPattern(ctx) {
    if (!grainTile) {
      const n = 512, c = document.createElement("canvas"); c.width = c.height = n;
      const x = c.getContext("2d"), im = x.createImageData(n, n), d = im.data;
      let a = 0x9e3779b9;
      const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      for (let i = 0; i < n * n; i++) {
        const v = (rnd() + rnd() + rnd() - 1.5) / 1.5;          // roughly bell-shaped, -1..1
        const o = i * 4, white = v > 0;
        d[o] = d[o + 1] = d[o + 2] = white ? 255 : 0; d[o + 3] = Math.min(255, Math.abs(v) * (white ? 230 : 300));   // light specks a little weaker, so blacks stay deep
      }
      x.putImageData(im, 0, 0); grainTile = c;
    }
    return ctx.createPattern(grainTile, "repeat");
  }
  function applyGrain(ctx, W, H, rect) {
    if (!(S.grain > 0)) return;
    const r = rect || { x: 0, y: 0, w: W, h: H }, k = Math.max(1, W / 2000);   // grain keeps the same look at any export size
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.globalAlpha = Math.min(1, (S.grain / 100) * 0.35);
    ctx.scale(k, k); ctx.fillStyle = grainPattern(ctx);
    ctx.fillRect(r.x / k, r.y / k, r.w / k, r.h / k);
    ctx.restore();
  }

  function render(canvas, forExport) {
    const g = geom(), F = g.front;
    canvas.width = g.W; canvas.height = g.H;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#101010"; ctx.fillRect(0, 0, g.W, g.H);
    if (g.wrap) paintBackSpine(ctx, g);
    drawArt(ctx, g.art.w, g.art.h, g.art);
    const shade = (y0, y1, a, fromTop) => {
      if (a <= 0) return;
      const gr = ctx.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, `rgba(0,0,0,${fromTop ? a : 0})`);
      gr.addColorStop(1, `rgba(0,0,0,${fromTop ? 0 : a})`);
      ctx.fillStyle = gr; ctx.fillRect(g.art.x, Math.min(y0, y1), g.art.w, Math.abs(y1 - y0));
    };
    shade(g.art.y, F.y + F.h * 0.4, S.topShade, true);
    shade(F.y + F.h * 0.72, g.art.y + g.art.h, S.botShade, false);
    applyGrain(ctx, g.W, g.H);

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const b of S.blocks) {
      if (!b.text || !b.text.trim()) continue;
      const px = Math.round((b.size / 100) * F.w);
      ctx.font = `${b.bold ? "bold " : ""}${px}px "${b.font}", serif`;
      try { ctx.letterSpacing = `${(b.spacing / 100) * px}px`; } catch {}
      const txt = b.upper ? b.text.toUpperCase() : b.text;
      const lines = wrapLines(ctx, txt, F.w * 0.86);
      const lh = px * 1.15;
      let y = F.y + (b.y / 100) * F.h - ((lines.length - 1) * lh) / 2;
      if (b.shadow) { ctx.shadowColor = "rgba(0,0,0,0.75)"; ctx.shadowBlur = px * 0.18; ctx.shadowOffsetY = px * 0.04; }
      else { ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
      ctx.fillStyle = b.color;
      // letterSpacing adds trailing space; nudge to keep optical centering
      const nudge = (() => { try { return (parseFloat(ctx.letterSpacing) || 0) / 2; } catch { return 0; } })();
      for (const ln of lines) { ctx.fillText(ln, F.x + F.w / 2 + nudge, y); y += lh; }
    }
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (g.wrap) { drawBackText(ctx, g); drawSpineText(ctx, g); }
    if (!forExport && g.wrap && S.wrap.guides) drawGuides(ctx, g);
    if (!forExport && maskCv && (maskMode || S.showMask)) drawMaskOverlay(ctx, g.art);
  }

  // Status: the small line on the left plus a clear bar above the preview (spinner + timer while busy, green when done, red on error).
  let barTimer = null, barStart = 0;
  function setStatus(root, msg, err) {
    const el = $("#cvStatus", root); if (el) { el.textContent = msg || ""; el.className = "cv-status" + (err ? " err" : ""); }
    const bar = $("#cvBar", root); if (!bar) return;
    const working = !err && /…/.test(msg || "") && !/^(Done|Saved|Note)/.test(msg || "");
    const state = !msg ? "idle" : err ? "err" : working ? "busy" : /^(Done|Saved|Back picture set)/.test(msg) ? "ok" : "info";
    if (state === "busy" && bar.dataset.state !== "busy") barStart = Date.now();
    bar.dataset.state = state;
    bar.className = "cv-bar " + state;
    $("#cvBarMsg", root).textContent = msg || "Ready.";
    $("#cvBarCancel", root).style.display = state === "busy" ? "" : "none";
    clearInterval(barTimer);
    const t = $("#cvBarTime", root);
    if (state === "busy") {
      const tick = () => { const s = Math.round((Date.now() - barStart) / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
      tick(); barTimer = setInterval(tick, 1000);
    } else t.textContent = "";
  }

  function loadArt(src, root) {
    return new Promise((res) => {
      const im = new Image();
      im.onload = () => { artImg = im; currentArtSrc = src; render($("#cvCanvas", root)); if (root._fit) root._fit(); render($("#cvCanvas", root)); if (root._upHint) root._upHint(); res(true); };
      im.onerror = () => { setStatus(root, "Could not load that image.", true); res(false); };
      im.src = src;
    });
  }

  function addGallery(root, dataUrl, knownId) {
    gallery.push(dataUrl);
    const g = $("#cvGallery", root);
    const wrap = document.createElement("span");
    wrap.className = "cv-thumb";
    const im = document.createElement("img");
    im.src = dataUrl;
    im.title = "Use as cover art";
    const idPromise = knownId ? Promise.resolve(knownId) : (api.coverGalleryAdd ? api.coverGalleryAdd(dataUrl) : Promise.resolve(null));
    wrap._id = idPromise;
    im.addEventListener("click", () => {
      g.querySelectorAll("img").forEach((x) => x.classList.remove("sel"));
      im.classList.add("sel");
      idPromise.then((id) => { S.artId = id; persist(); });
      loadArt(dataUrl, root);
    });
    const x = document.createElement("button");
    x.className = "cv-thumb-x"; x.textContent = "×"; x.title = "Delete this thumbnail";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      gallery = gallery.filter((u) => u !== dataUrl);
      idPromise.then((id) => { if (id && api.coverGalleryRemove) api.coverGalleryRemove(id); if (S.artId === id) { S.artId = null; persist(); } });
      wrap.remove();
    });
    wrap.appendChild(im); wrap.appendChild(x);
    g.appendChild(wrap);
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
    S.wrap = Object.assign({}, DEFAULTS.wrap, (saved && saved.wrap) || {});
    S.upscale = Object.assign({}, DEFAULTS.upscale, (saved && saved.upscale) || {});
    S.wrap.backPic = Object.assign({}, DEFAULTS.wrap.backPic, (saved && saved.wrap && saved.wrap.backPic) || {});
    backImg = null;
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
          <div class="cv-row" style="margin-top:6px"><button id="cvClearGal" style="flex:none" title="Remove all thumbnails (the picture on the cover stays)">Clear thumbnails</button></div>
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
          <label class="cv-check"><input id="cvMaskCrop" type="checkbox" ${S.maskCrop ? "checked" : ""}>Only the masked area, zoomed in (best for hands and faces; keeps the picture's full resolution)</label>
          <div class="cv-row"><label class="cv-small">Tries<input id="cvMaskTries" type="number" min="1" max="8" value="${S.maskTries}" style="width:60px"></label><button id="cvMaskGo">Edit masked area</button></div>
          <div class="cv-small">Paint red over what should change, describe the new content in the prompt above, press <b>Edit masked area</b>. Everything outside the red stays pixel-identical. With "Only the masked area" the app zooms into your mask, repaints it at full detail "Tries" times from the same starting picture, and pastes each result back (the mask stays so you can repeat). The result replaces the cover picture (zoom/shift/adjustments are baked in). Any checkpoint works; an "inpainting" checkpoint is best.</div>

          <h4>Upscale <span class="cv-small">(more pixels for print, same picture)</span></h4>
          <label class="modal-label">Upscale model</label>
          <select id="cvUpModel"></select>
          <div class="cv-row">
            <div><label class="modal-label">Make it</label>
              <select id="cvUpFactor">${[2, 3, 4].map((f) => `<option value="${f}" ${f === S.upscale.factor ? "selected" : ""}>${f}× bigger</option>`).join("")}</select></div>
            <div><label class="modal-label">Result</label><div id="cvUpSize" class="cv-small" style="padding-top:6px"></div></div>
          </div>
          <label class="cv-check"><input id="cvUpRefine" type="checkbox" ${S.upscale.refine ? "checked" : ""}>Add fine painterly detail (slower; uses the checkpoint above)</label>
          <label class="cv-small">Detail strength: <span id="cvUpDenVal">${S.upscale.denoise}</span> <span class="cv-small">(low = faithful, high = more new detail)</span><input id="cvUpDen" type="range" min="0.1" max="0.45" step="0.05" value="${S.upscale.denoise}"></label>
          <label class="modal-label">Detail style (generic words, not the picture's content)</label>
          <input id="cvUpPrompt" type="text" value="${esc(S.upscale.prompt)}">
          <div class="cv-row" style="margin-top:8px"><button id="cvUpGo">Upscale picture</button><button id="cvSaveFull" title="Save the picture at its full pixel size">Save picture at full size</button></div>
          <div id="cvUpHint" class="cv-small"></div>

          <h4>2 · Layout</h4>
          <label class="modal-label">Format</label>
          <select id="cvWrapOn"><option value="0">Front cover only (ebook / front image)</option><option value="1">Full paperback wrap: back + spine + front (KDP)</option></select>
          <div id="cvFrontOpts">
            <label class="modal-label">Cover size</label>
            <select id="cvLayout">${SIZES.map((z, i) => `<option value="${i}" ${i === S.layoutSize ? "selected" : ""}>${z.label}</option>`).join("")}</select>
          </div>
          <div id="cvWrapOpts" style="display:none">
            <div class="cv-row">
              <div><label class="modal-label">Trim size (in)</label><select id="cvTrim">${TRIMS.map((t) => `<option ${t === S.wrap.trim ? "selected" : ""}>${t}</option>`).join("")}</select></div>
              <div><label class="modal-label">Final page count</label><input id="cvPages" type="number" min="24" max="828" value="${S.wrap.pages}"></div>
            </div>
            <label class="modal-label">Paper / ink</label>
            <select id="cvPaper"><option value="white" ${S.wrap.paper === "white" ? "selected" : ""}>Black ink, white paper (0.002252 in/page)</option><option value="cream" ${S.wrap.paper === "cream" ? "selected" : ""}>Black ink, cream paper (0.0025 in/page)</option><option value="premium" ${S.wrap.paper === "premium" ? "selected" : ""}>Premium colour interior (0.002347 in/page)</option></select>
            <div id="cvWrapInfo" class="cv-status"></div>
            <div class="cv-row">
              <div><label class="modal-label">Back style</label><select id="cvBackStyle"><option value="solid" ${S.wrap.backStyle === "solid" ? "selected" : ""}>Solid colour</option><option value="art" ${S.wrap.backStyle === "art" ? "selected" : ""}>Blurred artwork</option><option value="picture" ${S.wrap.backStyle === "picture" ? "selected" : ""}>Own picture (e.g. a Swiss landscape)</option></select></div>
              <div style="flex:0 0 56px"><label class="modal-label">Back</label><input id="cvBackColor" type="color" value="${S.wrap.backColor}"></div>
              <div style="flex:0 0 56px"><label class="modal-label">Spine</label><input id="cvSpineColor" type="color" value="${S.wrap.spineColor}"></div>
            </div>
            <div id="cvBackPicOpts" style="display:none">
              <div class="cv-row"><button id="cvBackUse" title="Uses the picture that is on the cover right now">Use current picture as back picture</button><button id="cvBackUp">Upload…</button><button id="cvBackClear">Remove</button></div>
              <input type="file" id="cvBackFile" accept="image/*" style="display:none">
              <div class="cv-row">
                <label class="cv-small">Darkness <span id="cvBpDarkVal">${S.wrap.backPic.dark}</span><input id="cvBpDark" type="range" min="0" max="0.9" step="0.05" value="${S.wrap.backPic.dark}"></label>
                <label class="cv-small">Blur<input id="cvBpBlur" type="range" min="0" max="3" step="0.1" value="${S.wrap.backPic.blur}"></label>
              </div>
              <div class="cv-row">
                <label class="cv-small">Brightness <span id="cvBpBrightVal">${S.wrap.backPic.bright}</span><input id="cvBpBright" type="range" min="40" max="160" step="1" value="${S.wrap.backPic.bright}"></label>
                <label class="cv-small">Warmth <span id="cvBpWarmVal">${S.wrap.backPic.warm}</span> <span class="cv-small">(− cold, + warm)</span><input id="cvBpWarm" type="range" min="-100" max="100" step="1" value="${S.wrap.backPic.warm}"></label>
              </div>
              <div class="cv-row">
                <label class="cv-small">Zoom<input id="cvBpZoom" type="range" min="1" max="2.5" step="0.01" value="${S.wrap.backPic.zoom}"></label>
                <label class="cv-small">Shift X<input id="cvBpOx" type="range" min="-30" max="30" step="0.5" value="${S.wrap.backPic.ox}"></label>
                <label class="cv-small">Shift Y<input id="cvBpOy" type="range" min="-30" max="30" step="0.5" value="${S.wrap.backPic.oy}"></label>
              </div>
              <div id="cvBackPicInfo" class="cv-small"></div>
            </div>
            <div class="cv-row"><button id="cvMatch">Match back and spine colour to the art</button></div>
            <label class="modal-label">Back cover tagline (top)</label>
            <textarea id="cvTagline" rows="2">${esc(S.wrap.tagline)}</textarea>
            <label class="modal-label">Back cover blurb</label>
            <textarea id="cvBlurb" rows="6">${esc(S.wrap.blurb)}</textarea>
            <label class="modal-label">Author line (bottom left, optional)</label>
            <textarea id="cvFooter" rows="2">${esc(S.wrap.footer)}</textarea>
            <div class="cv-row">
              <div><label class="modal-label">Back font</label><input id="cvBackFont" list="cvFonts" value="${esc(S.wrap.backFont)}"></div>
              <div style="flex:0 0 56px"><label class="modal-label">Text</label><input id="cvBackText" type="color" value="${S.wrap.textColor}"></div>
            </div>
            <div class="cv-row">
              <label class="cv-small">Tagline size %<input id="cvTagSize" type="number" step="0.1" value="${S.wrap.tagSize}"></label>
              <label class="cv-small">Blurb size %<input id="cvBlurbSize" type="number" step="0.1" value="${S.wrap.blurbSize}"></label>
              <label class="cv-small">Blurb start %<input id="cvBlurbY" type="number" step="1" value="${S.wrap.blurbY}"></label>
            </div>
            <label class="cv-check"><input id="cvGuides" type="checkbox" ${S.wrap.guides ? "checked" : ""}>Show guides (trim, safe zone, spine, barcode). Not exported.</label>
          </div>
          <div class="cv-row">
            <label class="cv-small">Zoom<input id="cvZoom" type="range" min="1" max="2.5" step="0.01" value="${S.zoom}"></label>
            <label class="cv-small">Shift X<input id="cvOx" type="range" min="-30" max="30" step="0.5" value="${S.ox}"></label>
            <label class="cv-small">Shift Y<input id="cvOy" type="range" min="-30" max="30" step="0.5" value="${S.oy}"></label>
          </div>
          <div class="cv-small">Tip: drag the cover to move the picture (it snaps to the centre and never shows borders), double-click to centre, mouse wheel to zoom, or drop an image file onto it.</div>
          <div class="cv-row">
            <label class="cv-small">Brightness<input id="cvBright" type="range" min="40" max="160" step="1" value="${S.bright}"></label>
            <label class="cv-small">Contrast<input id="cvContrast" type="range" min="40" max="180" step="1" value="${S.contrast}"></label>
            <label class="cv-small">Saturation<input id="cvSat" type="range" min="0" max="200" step="1" value="${S.sat}"></label>
          </div>
          <div class="cv-row">
            <label class="cv-small">Sepia<input id="cvSepia" type="range" min="0" max="100" step="1" value="${S.sepia}"></label>
            <label class="cv-small">Soften<input id="cvBlur" type="range" min="0" max="2" step="0.05" value="${S.blur}"></label>
            <label class="cv-check"><input id="cvFlip" type="checkbox" ${S.flip ? "checked" : ""}>Flip</label>
            <button id="cvCenter" style="flex:none" title="Put the picture exactly in the middle (double-click the cover does the same)">Center</button>
            <button id="cvReset" style="flex:none">Reset picture</button>
          </div>
          <div class="cv-row">
            <label class="cv-small">Film grain <span id="cvGrainVal">${S.grain}</span> <span class="cv-small">(hides softness in enlarged pictures; 10 to 25 is subtle)</span><input id="cvGrain" type="range" min="0" max="100" step="1" value="${S.grain}"></label>
          </div>
          <div class="cv-row">
            <label class="cv-small">Top shade<input id="cvTop" type="range" min="0" max="1" step="0.05" value="${S.topShade}"></label>
            <label class="cv-small">Bottom shade<input id="cvBot" type="range" min="0" max="1" step="0.05" value="${S.botShade}"></label>
          </div>
          <div id="cvBlocks"></div>
          <datalist id="cvFonts">${FONTS.map((f) => `<option value="${f}">`).join("")}</datalist>
        </div>
        <div class="cv-col cv-right">
          <div id="cvBar" class="cv-bar idle" data-state="idle" role="status" aria-live="polite"><span class="cv-spin"></span><span id="cvBarMsg">Ready.</span><span id="cvBarTime" class="cv-bar-time"></span><button id="cvBarCancel" style="display:none">Cancel</button></div>
          <div class="cv-canvas-wrap"><canvas id="cvCanvas"></canvas></div>
          <div class="modal-buttons" style="width:100%">
            <span class="cv-small" style="flex:1;align-self:center">KDP: disclose AI-generated artwork when publishing.</span>
            <button id="cvPdf" style="display:none">Export PDF (KDP)</button><button id="cvArt" title="Save the picture only: no title, author, shading or guides">Export art only</button><button id="cvPng">Export PNG</button><button id="cvJpg">Export JPEG</button><button id="cvClose">Close</button>
          </div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(root);
    const canvas = $("#cvCanvas", root);
    // keep the shift inside what the zoom allows (no borders) and show the real range on the sliders
    function fitShift(snap) {
      const { mx, my } = shiftLimits(), cl = (v, m) => Math.max(-m, Math.min(m, v));
      S.ox = cl(S.ox, mx); S.oy = cl(S.oy, my);
      if (snap) { if (Math.abs(S.ox) < 1) S.ox = 0; if (Math.abs(S.oy) < 1) S.oy = 0; }  // click into the exact centre
      const set = (id, v, m) => { const el = $("#" + id, root); el.min = -Math.max(m, 0.5); el.max = Math.max(m, 0.5); el.value = v; el.disabled = m < 0.05; };
      set("cvOx", S.ox, mx); set("cvOy", S.oy, my);
      if (root._vals) root._vals();
    }
    root._fit = fitShift;
    const redraw = () => { fitShift(); render(canvas); if (root._upHint) root._upHint(); persist(); };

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
    $("#cvGrain", root).addEventListener("input", (e) => { S.grain = parseFloat(e.target.value) || 0; $("#cvGrainVal", root).textContent = S.grain; redraw(); });
    $("#cvFlip", root).addEventListener("change", (e) => { S.flip = e.target.checked; redraw(); });
    const center = () => { S.ox = 0; S.oy = 0; redraw(); };
    $("#cvCenter", root).addEventListener("click", center);
    $("#cvCanvas", root).addEventListener("dblclick", () => { if (!maskMode) center(); });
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
    $("#cvMaskCrop", root).addEventListener("change", (e) => { S.maskCrop = e.target.checked; persist(); });
    $("#cvMaskTries", root).addEventListener("input", (e) => { S.maskTries = Math.max(1, Math.min(8, parseInt(e.target.value, 10) || 1)); persist(); });
    $("#cvMaskGo", root).addEventListener("click", async () => {
      if (busy) return;
      if (!artImg) { setStatus(root, "Upload a picture or generate one first.", true); return; }
      if (S.mode === "custom") { setStatus(root, "Masked edit uses the built-in workflow. Switch Workflow to Built-in.", true); return; }
      ensureMask();
      if (!maskHasPixels()) { setStatus(root, "Paint the area to change first (Paint mask).", true); return; }
      const neg = [S.negative.trim(), NEG_BASE].filter(Boolean).join(", ");
      const resetView = () => {
        Object.assign(S, { zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100, blur: 0, sepia: 0, flip: false });
        ["Zoom:zoom", "Ox:ox", "Oy:oy", "Bright:bright", "Contrast:contrast", "Sat:sat", "Blur:blur", "Sepia:sepia"].forEach((q) => { const [i, k] = q.split(":"); $("#cv" + i, root).value = S[k]; });
        $("#cvFlip", root).checked = false;
      };
      busy = true; $("#cvGen", root).disabled = true; $("#cvMaskGo", root).disabled = true; $("#cvUpGo", root).disabled = true; $("#cvCancel", root).disabled = false;
      const done = () => { busy = false; $("#cvGen", root).disabled = false; $("#cvMaskGo", root).disabled = false; $("#cvUpGo", root).disabled = false; $("#cvCancel", root).disabled = true; };
      try {
        if (S.maskCrop) {
          const [gw, gh] = S.genSize.split("x").map(Number);
          const job = bakeCrop(gw * gh);
          const tries = Math.max(1, Math.min(8, S.maskTries | 0 || 1));
          let first = null, made = 0;
          for (let i = 0; i < tries; i++) {
            setStatus(root, `Repainting the masked area (zoomed ${job.zoomFactor.toFixed(1)}×) — try ${i + 1}/${tries}…`);
            const params = { checkpoint: S.checkpoint, prompt: S.prompt, negative: neg, width: job.rw, height: job.rh, seed: Math.floor(Math.random() * 1e15),
              steps: S.steps, cfg: S.cfg, sampler: S.sampler, scheduler: S.scheduler, initImageDataUrl: job.art, maskDataUrl: job.mask, denoise: S.maskDenoise };
            const r = await api.comfyGenerate({ url: S.url, mode: "builtin", params, workflowText: "" });
            if (!r.ok) { setStatus(root, r.error, true); break; }
            const url = await pasteCrop(job, r.images[0].dataUrl);
            const im = addGallery(root, url); if (!first) first = im; made++;
          }
          done();
          if (first) { resetView(); first.click(); setStatus(root, `Done — ${made} version(s) added as thumbnails; click one to use it. The mask stays, so you can press the button again for more.`); }
          return;
        }
        const baked = bakeForAI(Math.max(...S.genSize.split("x").map(Number)));
        setStatus(root, "Editing masked area…");
        const params = { checkpoint: S.checkpoint, prompt: S.prompt, negative: neg, width: baked.w, height: baked.h, seed: Math.floor(Math.random() * 1e15),
          steps: S.steps, cfg: S.cfg, sampler: S.sampler, scheduler: S.scheduler, initImageDataUrl: baked.art, maskDataUrl: baked.mask, denoise: S.maskDenoise };
        const r = await api.comfyGenerate({ url: S.url, mode: "builtin", params, workflowText: "" });
        done();
        if (!r.ok) { setStatus(root, r.error, true); return; }
        resetView();
        ensureMask().getContext("2d").clearRect(0, 0, maskCv.width, maskCv.height);
        const im = addGallery(root, r.images[0].dataUrl); im.click();
        setStatus(root, "Done — masked area repainted. Mask cleared; paint again to keep editing.");
      } catch (e) { done(); setStatus(root, String(e.message || e), true); }
    });
    $("#cvUpFactor", root).addEventListener("change", () => { S.upscale.factor = parseInt($("#cvUpFactor", root).value, 10) || 3; updateUpHint(); persist(); });
    $("#cvUpModel", root).addEventListener("change", (e) => { S.upscale.model = e.target.value; persist(); });
    $("#cvUpRefine", root).addEventListener("change", (e) => { S.upscale.refine = e.target.checked; persist(); });
    $("#cvUpDen", root).addEventListener("input", (e) => { S.upscale.denoise = parseFloat(e.target.value); $("#cvUpDenVal", root).textContent = S.upscale.denoise; persist(); });
    $("#cvUpPrompt", root).addEventListener("input", (e) => { S.upscale.prompt = e.target.value; persist(); });
    $("#cvSaveFull", root).addEventListener("click", async () => {
      if (!currentArtSrc) { setStatus(root, "No picture on the cover yet.", true); return; }
      let src = currentArtSrc;
      if (!/^data:image\/(png|jpeg);base64,/.test(src)) {
        const c = document.createElement("canvas"); c.width = artImg.width; c.height = artImg.height;
        c.getContext("2d").drawImage(artImg, 0, 0); src = c.toDataURL("image/png");
      }
      const title = (S.blocks[0].text || "cover").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "cover";
      const r = await api.saveImage(src, title + `_picture_${artImg.width}x${artImg.height}`);
      if (r && r.ok) setStatus(root, "Saved: " + r.filePath); else if (r && r.error) setStatus(root, r.error, true);
    });
    $("#cvUpGo", root).addEventListener("click", async () => {
      if (busy) return;
      if (!artImg || !currentArtSrc) { setStatus(root, "Upload a picture or generate one first.", true); return; }
      if (!S.upscale.model) { setStatus(root, "No upscale model selected. Install RealESRGAN_x4plus.pth in ComfyUI\\models\\upscale_models, restart ComfyUI and press Connect.", true); return; }
      const f = parseInt($("#cvUpFactor", root).value, 10) || 3;
      const targetW = artImg.width * f, targetH = artImg.height * f;
      const params = { imageDataUrl: currentArtSrc, model: S.upscale.model, targetW, targetH, refine: null };
      if (S.upscale.refine) {
        const long = Math.max(artImg.width, artImg.height), k = Math.max(1, 1920 / long);
        params.refine = {
          checkpoint: S.checkpoint, prompt: S.upscale.prompt, negative: [S.negative.trim(), NEG_BASE].filter(Boolean).join(", "),
          width: artImg.width * k, height: artImg.height * k, seed: Math.floor(Math.random() * 1e15),
          steps: Math.max(20, Math.min(S.steps, 30)), cfg: Math.min(S.cfg, 6), sampler: S.sampler, scheduler: S.scheduler, denoise: S.upscale.denoise,
        };
      }
      busy = true; $("#cvGen", root).disabled = true; $("#cvMaskGo", root).disabled = true; $("#cvUpGo", root).disabled = true; $("#cvCancel", root).disabled = false;
      setStatus(root, `Upscaling to ${targetW}×${targetH}${params.refine ? " with detail pass" : ""}… (can take a few minutes the first time)`);
      const r = await api.comfyUpscale({ url: S.url, params });
      busy = false; $("#cvGen", root).disabled = false; $("#cvMaskGo", root).disabled = false; $("#cvUpGo", root).disabled = false; $("#cvCancel", root).disabled = true;
      if (!r.ok) { setStatus(root, r.error, true); return; }
      const im = addGallery(root, r.images[0].dataUrl); im.click();
      setStatus(root, `Done — picture is now ${targetW}×${targetH}. Position, zoom and adjustments are unchanged.${r.note ? " " + r.note : ""}`, !!r.note);
    });
    // drag to move, wheel to zoom, drop a file
    let drag = null;
    let painting = false, erase = false, lastPt = null;
    const brushPx = () => parseFloat($("#cvBrush", root).value) * 1.0;
    function paintAt(e) {
      const m = ensureMask(), r = canvas.getBoundingClientRect(), c = m.getContext("2d");
      const ga = geom().art;
      const x = (((e.clientX - r.left) / r.width) * canvas.width - ga.x) / ga.w * m.width, y = (((e.clientY - r.top) / r.height) * canvas.height - ga.y) / ga.h * m.height;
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
      const ga = geom().art, kx = canvas.width / ga.w, ky = canvas.height / ga.h;
      S.ox = drag.ox + ((e.clientX - drag.x) / r.width) * 100 * kx;
      S.oy = drag.oy + ((e.clientY - drag.y) / r.height) * 100 * ky;
      fitShift(true); render(canvas);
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
    const W_ = () => S.wrap;
    function refreshWrapUi() {
      const on = !!S.wrap.on, g = geom();
      $("#cvWrapOn", root).value = on ? "1" : "0";
      $("#cvFrontOpts", root).style.display = on ? "none" : ""; $("#cvWrapOpts", root).style.display = on ? "" : "none";
      $("#cvPdf", root).style.display = on ? "" : "none";
      if (on) {
        const sp = g.spineIn.toFixed(3), sTxt = S.wrap.pages >= 79 ? "spine text on" : "under 79 pages: KDP allows no spine text";
        $("#cvWrapInfo", root).textContent = `Spine ${sp} in · full cover ${g.inW.toFixed(3)} × ${g.inH.toFixed(3)} in = ${g.W} × ${g.H} px at 300 DPI · ${sTxt}. Check against KDP's cover template before uploading.`;
      }
    }
    $("#cvWrapOn", root).addEventListener("change", (e) => { S.wrap.on = e.target.value === "1"; maskCv = null; refreshWrapUi(); redraw(); });
    $("#cvTrim", root).addEventListener("change", (e) => { S.wrap.trim = e.target.value; maskCv = null; refreshWrapUi(); redraw(); });
    $("#cvPages", root).addEventListener("input", (e) => { S.wrap.pages = Math.max(0, parseInt(e.target.value, 10) || 0); refreshWrapUi(); redraw(); });
    $("#cvPaper", root).addEventListener("change", (e) => { S.wrap.paper = e.target.value; refreshWrapUi(); redraw(); });
    const showBackOpts = () => {
      $("#cvBackPicOpts", root).style.display = S.wrap.backStyle === "picture" ? "" : "none";
      $("#cvBackPicInfo", root).textContent = backImg ? `Back picture: ${backImg.width}×${backImg.height} px.` + (backImg.width < 1800 ? " For print it should be at least about 1850 px wide: upscale it first (click its thumbnail, Upscale, then use it as back picture again)." : "")
        : "No back picture yet. Generate or upload one, click its thumbnail, then press \"Use current picture as back picture\". Click the front thumbnail again afterwards.";
    };
    $("#cvBackStyle", root).addEventListener("change", (e) => { S.wrap.backStyle = e.target.value; showBackOpts(); redraw(); });
    const loadBackImg = (url) => new Promise((res) => { const im = new Image(); im.onload = () => { backImg = im; res(true); }; im.onerror = () => res(false); im.src = url; });
    const setBackPic = async (url) => {
      if (!(await loadBackImg(url))) { setStatus(root, "Could not read that image.", true); return; }
      if (api.coverBackSave) await api.coverBackSave(/^data:image\/(png|jpeg);/.test(url) ? url : (() => { const c = document.createElement("canvas"); c.width = backImg.width; c.height = backImg.height; c.getContext("2d").drawImage(backImg, 0, 0); return c.toDataURL("image/png"); })());
      S.wrap.backPic.has = true; S.wrap.backStyle = "picture"; $("#cvBackStyle", root).value = "picture"; showBackOpts(); redraw();
      setStatus(root, "Back picture set. Turn on the full-wrap format to see it.");
    };
    $("#cvBackUse", root).addEventListener("click", () => { if (!currentArtSrc) { setStatus(root, "Put the picture you want on the cover first (click its thumbnail).", true); return; } setBackPic(currentArtSrc); });
    $("#cvBackUp", root).addEventListener("click", () => $("#cvBackFile", root).click());
    $("#cvBackFile", root).addEventListener("change", (e) => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => setBackPic(rd.result); rd.readAsDataURL(f); e.target.value = ""; });
    $("#cvBackClear", root).addEventListener("click", async () => { backImg = null; S.wrap.backPic.has = false; if (S.wrap.backStyle === "picture") { S.wrap.backStyle = "solid"; $("#cvBackStyle", root).value = "solid"; } if (api.coverBackClear) await api.coverBackClear(); showBackOpts(); redraw(); });
    const bpBind = (id, key, label) => $("#" + id, root).addEventListener("input", (e) => { S.wrap.backPic[key] = parseFloat(e.target.value) || 0; if (label) $("#" + label, root).textContent = S.wrap.backPic[key]; redraw(); });
    bpBind("cvBpDark", "dark", "cvBpDarkVal"); bpBind("cvBpBlur", "blur"); bpBind("cvBpZoom", "zoom"); bpBind("cvBpOx", "ox"); bpBind("cvBpOy", "oy"); bpBind("cvBpBright", "bright", "cvBpBrightVal"); bpBind("cvBpWarm", "warm", "cvBpWarmVal");
    root._showBack = showBackOpts;
    if (S.wrap.backPic.has && api.coverBackLoad) api.coverBackLoad().then(async (u) => { if (u && (await loadBackImg(u))) { showBackOpts(); render(canvas); } else { S.wrap.backPic.has = false; showBackOpts(); } });
    else showBackOpts();
    const wb = (id, key, num) => $("#" + id, root).addEventListener("input", (e) => { W_()[key] = num ? parseFloat(e.target.value) || 0 : e.target.value; redraw(); });
    wb("cvBackColor", "backColor"); wb("cvSpineColor", "spineColor"); wb("cvTagline", "tagline"); wb("cvBlurb", "blurb"); wb("cvFooter", "footer");
    wb("cvBackFont", "backFont"); wb("cvBackText", "textColor"); wb("cvTagSize", "tagSize", 1); wb("cvBlurbSize", "blurbSize", 1); wb("cvBlurbY", "blurbY", 1);
    $("#cvGuides", root).addEventListener("change", (e) => { S.wrap.guides = e.target.checked; redraw(); });
    $("#cvMatch", root).addEventListener("click", () => {
      if (!artImg) return;
      const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d");
      x.drawImage(artImg, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data;
      const hex = "#" + [0, 1, 2].map((i) => Math.round(d[i] * 0.35).toString(16).padStart(2, "0")).join("");
      S.wrap.backColor = S.wrap.spineColor = hex; $("#cvBackColor", root).value = hex; $("#cvSpineColor", root).value = hex; redraw();
    });
    refreshWrapUi();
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
    let upscalers = [];
    function needFactor() {
      if (!artImg) return 0;
      const ga = geom().art;
      return Math.max(ga.w / artImg.width, ga.h / artImg.height) * S.zoom;
    }
    function updateUpHint() {
      const f = parseInt($("#cvUpFactor", root).value, 10) || 3;
      const out = $("#cvUpSize", root), hint = $("#cvUpHint", root);
      if (!artImg) { out.textContent = "—"; hint.textContent = "Upload or generate a picture first."; return; }
      const w = artImg.width * f, h = artImg.height * f;
      out.textContent = `${artImg.width}×${artImg.height} → ${w}×${h}`;
      const need = needFactor();
      let msg = need > 1.02
        ? `Your layout needs about ${Math.ceil(artImg.width * need)}×${Math.ceil(artImg.height * need)} pixels for sharp 300 dpi printing (the picture is ${artImg.width}×${artImg.height}).`
        : "The picture already has enough pixels for the current layout; upscaling is optional.";
      if (!upscalers.length) msg = "No upscale model found in ComfyUI. Put RealESRGAN_x4plus.pth into ComfyUI\\models\\upscale_models, restart ComfyUI and press Connect. " + msg;
      hint.textContent = msg;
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
      upscalers = r.upscalers || [];
      const pref = upscalers.find((n) => n === S.upscale.model) || upscalers.find((n) => /realesrgan.*x4|x4.*realesrgan/i.test(n)) || upscalers.find((n) => /x?4x?/i.test(n)) || upscalers[0] || "";
      S.upscale.model = fillSelect("cvUpModel", upscalers, pref);
      updateUpHint();
      persist();
    }
    root._upHint = () => { updateUpHint(); refreshVals(); };
    // Show the current number next to every slider that has none yet (Brightness 100, Contrast 100, ...)
    const valSpans = [];
    root.querySelectorAll('input[type="range"]').forEach((inp) => {
      const lab = inp.closest("label");
      if (!lab || lab.querySelector('span[id$="Val"]')) return;          // already shows its value
      const sp = document.createElement("span"); sp.className = "cv-val";
      lab.insertBefore(sp, inp); valSpans.push([inp, sp]);
      inp.addEventListener("input", () => { sp.textContent = fmtVal(inp); });
    });
    function fmtVal(inp) { const v = parseFloat(inp.value), st = parseFloat(inp.step) || 1; return st < 1 ? String(+v.toFixed(st < 0.05 ? 2 : st < 0.5 ? 2 : 1)) : String(Math.round(v)); }
    function refreshVals() { for (const [inp, sp] of valSpans) sp.textContent = fmtVal(inp); }
    root._vals = refreshVals;
    refreshVals();
    $("#cvConnect", root).addEventListener("click", connect);
    fillSelect("cvCkpt", S.checkpoint ? [S.checkpoint] : [], S.checkpoint);
    fillSelect("cvSampler", [S.sampler], S.sampler); fillSelect("cvSched", [S.scheduler], S.scheduler);
    connect();

    $("#cvPick", root).addEventListener("click", async () => {
      const r = await api.comfyPickWorkflow(); if (!r) return;
      if (!r.ok) { setStatus(root, r.error, true); return; }
      workflowText = r.text; workflowName = r.name; $("#cvWfName", root).textContent = "Loaded: " + r.name; setStatus(root, "");
    });

    $("#cvClearGal", root).addEventListener("click", () => { gallery = []; $("#cvGallery", root).innerHTML = ""; if (api.coverGalleryClear) api.coverGalleryClear(); S.artId = null; persist(); });
    $("#cvLoadImg", root).addEventListener("click", () => $("#cvFile", root).click());
    $("#cvFile", root).addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { const im = addGallery(root, rd.result); im.click(); };
      rd.readAsDataURL(f); e.target.value = "";
    });

    $("#cvCancel", root).addEventListener("click", () => { api.comfyInterrupt(S.url); setStatus(root, "Cancelling…"); });
    $("#cvBarCancel", root).addEventListener("click", () => { api.comfyInterrupt(S.url); setStatus(root, "Cancelling…"); });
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
    $("#cvPdf", root).addEventListener("click", async () => {
      const g = geom(); render(canvas, true);
      const url = canvas.toDataURL("image/jpeg", 0.95); render(canvas);
      const title = (S.blocks[0].text || "cover").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "cover";
      const r = await api.savePdf({ dataUrl: url, wPx: g.W, hPx: g.H, wPt: g.inW * 72, hPt: g.inH * 72, name: title + "_wrap" });
      if (r && r.ok) setStatus(root, "Saved: " + r.filePath); else if (r && r.error) setStatus(root, r.error, true);
    });
    $("#cvArt", root).addEventListener("click", async () => {
      if (!artImg) { setStatus(root, "No picture on the cover yet.", true); return; }
      const ga = geom().art, c = document.createElement("canvas");
      c.width = Math.round(ga.w); c.height = Math.round(ga.h);
      const cx = c.getContext("2d"); cx.fillStyle = "#101010"; cx.fillRect(0, 0, c.width, c.height);
      drawArt(cx, c.width, c.height, { x: 0, y: 0, w: c.width, h: c.height });
      applyGrain(cx, c.width, c.height);
      const title = (S.blocks[0].text || "cover").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "cover";
      const r = await api.saveImage(c.toDataURL("image/png"), title + "_art_only");
      if (r && r.ok) setStatus(root, "Saved art only: " + r.filePath); else if (r && r.error) setStatus(root, r.error, true);
    });
    $("#cvPng", root).addEventListener("click", () => exportAs("image/png"));
    $("#cvJpg", root).addEventListener("click", () => exportAs("image/jpeg"));
    const closeWin = () => { clearTimeout(saveTimer); clearInterval(barTimer); if (api.coverSave) api.coverSave(S); root.remove(); };   // save right away, nothing lost
    $("#cvClose", root).addEventListener("click", closeWin);
    root.addEventListener("mousedown", (e) => { if (e.target === root) closeWin(); });

    render(canvas);
    // bundled fonts load lazily: load them, then draw again so title, spine and back use the right letters
    if (document.fonts && document.fonts.load) {
      Promise.all(["400", "700"].map((w) => document.fonts.load(`${w} 40px "Cinzel"`, "AÀ"))).then(() => { render(canvas); }).catch(() => {});
    }
    // restore saved thumbnails and the picture that was on the cover
    if (api.coverGalleryLoad) {
      const saved = await api.coverGalleryLoad();
      let sel = null;
      for (const it of saved) { const im = addGallery(root, it.dataUrl, it.id); if (it.id === S.artId) sel = im; }
      if (sel) { sel.parentNode.parentNode.querySelectorAll("img").forEach((x) => x.classList.remove("sel")); sel.classList.add("sel"); await loadArt(sel.src, root); }
    }
  }

  window.ScrittoIACover = { open, _render: (c, s, img) => { S = s; artImg = img; render(c); } };
  const btn = document.getElementById("coverBtn");
  if (btn) btn.addEventListener("click", open);
})();
