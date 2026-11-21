// Book memory: searches the author's own text (manuscript, lorebook, research notes) so the model can
// "remember" facts that do not fit in its small context window. Uses local embeddings from Ollama
// (default nomic-embed-text, run on CPU so it does not push the writing model out of VRAM) and falls
// back to keyword ranking if the embedding model is unavailable.
const crypto = require("crypto");
const fs = require("fs/promises");
const { rankChunks } = require("./research");

const DEFAULT_URL = "http://localhost:11434";
const DEFAULT_EMBED = "nomic-embed-text";
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 20);

let cache = { model: "", vecs: {} };      // hash -> base64 Float32
let cacheFile = null, cacheLoaded = false;
let chunks = [];                           // current chunks: {doc,label,heading,text,h,vec?}
let mode = "keywords", warning = "";

function setCacheFile(p) { cacheFile = p; }

async function loadCache() {
  if (cacheLoaded || !cacheFile) return;
  cacheLoaded = true;
  try { const c = JSON.parse(await fs.readFile(cacheFile, "utf8")); if (c && c.vecs) cache = c; } catch {}
}
async function saveCache() {
  if (!cacheFile) return;
  try { await fs.writeFile(cacheFile, JSON.stringify(cache), "utf8"); } catch {}
}

const toB64 = (arr) => Buffer.from(new Float32Array(arr).buffer).toString("base64");
const fromB64 = (b) => { const buf = Buffer.from(b, "base64"); return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4); };

/** Splits one document into ~900-character chunks along paragraph lines, remembering the nearest heading. */
function splitDoc(doc, target = 900, max = 1400) {
  const out = []; let heading = "", cur = "";
  const flush = () => { const t = cur.trim(); if (t.length > 40) out.push({ doc: doc.id, label: doc.label, heading, text: t, h: sha(doc.id + "|" + t) }); cur = ""; };
  for (const raw of String(doc.text || "").split(/\n/)) {
    const line = raw.trim();
    if (!line) { if (cur.length >= target) flush(); else if (cur) cur += "\n"; continue; }
    if (/^#{1,6}\s/.test(line)) { flush(); heading = line.replace(/^#+\s*/, "").slice(0, 80); cur = line + "\n"; continue; }
    if (line.length > max) {
      flush();
      for (let i = 0; i < line.length; i += target) { cur = line.slice(i, i + target); flush(); }
      continue;
    }
    if (cur.length + line.length > max) flush();
    cur += (cur && !cur.endsWith("\n") ? "\n" : "") + line;
    if (cur.length >= target) flush();
  }
  flush();
  return out;
}

async function embed(texts, { baseUrl = DEFAULT_URL, model = DEFAULT_EMBED, prefix = "search_document: " } = {}) {
  const input = texts.map((t) => prefix + t);
  const body = { model, input, options: { num_gpu: 0 }, keep_alive: "10m" };
  let res;
  try {
    res = await fetch(`${baseUrl}/api/embed`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Can't reach Ollama at ${baseUrl}. Start Ollama to use book memory embeddings.`);
  }
  if (res.status === 404) {
    const t = await res.text().catch(() => "");
    if (/not found/i.test(t)) throw new Error(`Embedding model '${model}' is not installed. Run:  ollama pull ${model}`);
    // older Ollama: one-by-one endpoint
    const vecs = [];
    for (const p of input) {
      const r = await fetch(`${baseUrl}/api/embeddings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, prompt: p, options: { num_gpu: 0 } }) });
      if (!r.ok) throw new Error(`Ollama embeddings failed (${r.status}).`);
      vecs.push((await r.json()).embedding);
    }
    return vecs;
  }
  if (!res.ok) throw new Error(`Ollama embeddings failed (${res.status}).`);
  const d = await res.json();
  if (!Array.isArray(d.embeddings) || d.embeddings.length !== input.length) throw new Error("Unexpected answer from Ollama embeddings.");
  return d.embeddings;
}

/** Brings the index up to date with the given documents. Only new or changed chunks are embedded. */
async function sync(docs, { baseUrl = DEFAULT_URL, model = DEFAULT_EMBED, useEmbeddings = true } = {}) {
  await loadCache();
  if (cache.model !== model) cache = { model, vecs: {} };
  chunks = docs.flatMap((d) => splitDoc(d));
  warning = ""; mode = "keywords";
  let embedded = 0;
  if (useEmbeddings) {
    const need = chunks.filter((c) => !cache.vecs[c.h]);
    try {
      for (let i = 0; i < need.length; i += 16) {
        const batch = need.slice(i, i + 16);
        const vecs = await embed(batch.map((c) => c.text), { baseUrl, model });
        batch.forEach((c, j) => { cache.vecs[c.h] = toB64(vecs[j]); });
        embedded += batch.length;
      }
      mode = "embeddings";
    } catch (e) { warning = String(e.message || e); }
    // keep the cache small: drop vectors of text that no longer exists
    const live = new Set(chunks.map((c) => c.h));
    for (const h of Object.keys(cache.vecs)) if (!live.has(h)) delete cache.vecs[h];
    if (embedded || need.length === 0) await saveCache();
    if (mode === "embeddings") for (const c of chunks) c.vec = fromB64(cache.vecs[c.h]);
  }
  return { chunks: chunks.length, embedded, mode, warning };
}

function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na * nb) || 1);
}

const norm = (s) => String(s).replace(/\s+/g, " ").trim();

/** Most relevant chunks for a query. excludeTexts: text already present in the prompt (skip duplicates). */
async function query(q, { k = 4, maxChars = 4000, excludeTexts = [], baseUrl = DEFAULT_URL, model = DEFAULT_EMBED } = {}) {
  if (!chunks.length || !String(q).trim()) return { passages: [], mode };
  const ex = excludeTexts.map(norm).filter(Boolean);
  let pool = chunks.filter((c) => { const probe = norm(c.text).slice(0, 100); return !ex.some((e) => e.includes(probe)); });
  if (!pool.length) return { passages: [], mode };
  let scored;
  const kw = rankChunks(q, pool);
  const kmax = Math.max(1e-9, ...kw.map((c) => c.score));
  if (mode === "embeddings") {
    let qv = null;
    try { qv = (await embed([q.slice(0, 2000)], { baseUrl, model, prefix: "search_query: " }))[0]; } catch (e) { warning = String(e.message || e); }
    if (qv) scored = kw.map((c) => ({ ...c, score: cosine(qv, c.vec) + 0.25 * (c.score / kmax) }));
  }
  if (!scored) scored = kw;
  scored.sort((a, b) => b.score - a.score);
  const out = []; let used = 0;
  for (const c of scored) {
    if (out.length >= k) break;
    if (c.score <= 0) break;
    if (used + c.text.length > maxChars) continue;
    out.push({ label: c.label, heading: c.heading, text: c.text, score: Math.round(c.score * 1000) / 1000 }); used += c.text.length;
  }
  return { passages: out, mode, warning };
}

function status() { return { chunks: chunks.length, mode, warning }; }

module.exports = { setCacheFile, sync, query, status, splitDoc, embed, cosine };
