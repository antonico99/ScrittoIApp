// Web research for the novelist: Wikipedia, Brave / SearXNG search, page fetch to plain text,
// and keyword ranking of passages. Runs in the main process (no CORS, keys stay out of the renderer).
// Test hooks: SCRITTOIA_WIKI_BASE / SCRITTOIA_BRAVE_BASE point the calls at a mock server.
const wikiBase = (l) => process.env.SCRITTOIA_WIKI_BASE || `https://${l}.wikipedia.org`;
const braveBase = () => process.env.SCRITTOIA_BRAVE_BASE || "https://api.search.brave.com";
const UA = "ScrittoIA/1.0 (local novel-writing app; research helper)";

async function http(url, { headers = {}, timeoutMs = 15000, maxBytes = 3_000_000 } = {}) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) addresses are supported.");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en,it;q=0.8,de;q=0.6,fr;q=0.5", ...headers }, signal: ctl.signal, redirect: "follow" });
  } catch (e) {
    throw new Error(e.name === "AbortError" ? `Timed out: ${u.host}` : `Can't reach ${u.host} (offline or blocked).`);
  } finally { clearTimeout(t); }
  if (!res.ok) throw new Error(`${u.host} answered ${res.status}.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`${u.host}: page too large.`);
  return { text: buf.toString("utf8"), type: res.headers.get("content-type") || "" };
}

async function getJson(url, headers) {
  const r = await http(url, { headers: { Accept: "application/json", ...(headers || {}) } });
  try { return JSON.parse(r.text); } catch { throw new Error("The server did not return JSON."); }
}

const decode = (s) => s
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

function htmlToText(html) {
  let h = String(html);
  h = h.replace(/<!--[\s\S]*?-->/g, " ");
  h = h.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template|figure)\b[\s\S]*?<\/\1>/gi, " ");
  const m = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(h);
  if (m && m[2].length > 1500) h = m[2];
  h = h.replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/blockquote|\/section)\b[^>]*>/gi, "\n");
  h = h.replace(/<[^>]+>/g, "");
  h = decode(h);
  return h.split("\n").map((l) => l.replace(/[ \t ]+/g, " ").trim()).filter((l) => l.length >= 30).join("\n\n");
}

const stripTags = (s) => decode(String(s || "").replace(/<[^>]+>/g, ""));

// ---------- search sources ----------
async function wikiSearch(query, lang = "en", limit = 6) {
  const l = /^[a-z]{2,3}$/.test(lang) ? lang : "en";
  const url = `${wikiBase(l)}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&utf8=1`;
  const d = await getJson(url);
  return (d.query?.search || []).map((r) => ({
    kind: "wiki", lang: l, title: r.title,
    url: `https://${l}.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: stripTags(r.snippet),
  }));
}

async function wikiPage(title, lang = "en") {
  const l = /^[a-z]{2,3}$/.test(lang) ? lang : "en";
  const url = `${wikiBase(l)}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&titles=${encodeURIComponent(title)}&format=json&utf8=1`;
  const d = await getJson(url);
  const pages = Object.values(d.query?.pages || {});
  const text = pages[0]?.extract || "";
  if (!text) throw new Error(`Wikipedia (${l}) has no text for "${title}".`);
  return text;
}

async function braveSearch(query, key, count = 8) {
  const d = await getJson(`${braveBase()}/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`,
    { "X-Subscription-Token": key, "Accept-Encoding": "identity" });
  return (d.web?.results || []).map((r) => ({ kind: "web", title: stripTags(r.title), url: r.url, snippet: stripTags(r.description) }));
}

async function searxSearch(query, base) {
  const u = String(base).replace(/\/+$/, "");
  const d = await getJson(`${u}/search?q=${encodeURIComponent(query)}&format=json`);
  return (d.results || []).slice(0, 8).map((r) => ({ kind: "web", title: stripTags(r.title), url: r.url, snippet: stripTags(r.content) }));
}

/** sources: { wiki: ["en","it"], braveKey, searxUrl, web: bool }. Never throws for a single failing source. */
async function search(query, sources = {}) {
  const jobs = [], errors = [];
  for (const l of sources.wiki || []) jobs.push(wikiSearch(query, l).catch((e) => { errors.push(`Wikipedia ${l}: ${e.message}`); return []; }));
  if (sources.web) {
    if (sources.braveKey) jobs.push(braveSearch(query, sources.braveKey).catch((e) => { errors.push(`Brave: ${e.message}`); return []; }));
    else if (sources.searxUrl) jobs.push(searxSearch(query, sources.searxUrl).catch((e) => { errors.push(`SearXNG: ${e.message}`); return []; }));
    else errors.push("Web search needs a Brave key or a SearXNG address (see Research settings).");
  }
  const results = (await Promise.all(jobs)).flat();
  const seen = new Set();
  return { results: results.filter((r) => !seen.has(r.url) && seen.add(r.url)), errors };
}

// ---------- reading + ranking ----------
async function readItem(item) {
  if (item.kind === "wiki") return { title: item.title, url: item.url, text: await wikiPage(item.title, item.lang) };
  const r = await http(item.url);
  const text = /html|xml/i.test(r.type) || /^\s*</.test(r.text) ? htmlToText(r.text) : r.text;
  if (text.length < 200) throw new Error(`${new URL(item.url).host}: no readable text found.`);
  let title = item.title;
  if (!title) { const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(r.text); title = m ? stripTags(m[1]).trim() : item.url; }
  return { title, url: item.url, text };
}

function chunkText(text, size = 1000) {
  const paras = String(text).split(/\n{1,}/).map((p) => p.trim()).filter(Boolean);
  const out = []; let cur = "";
  for (const p of paras) {
    if (cur && cur.length + p.length > size) { out.push(cur); cur = ""; }
    if (p.length > size * 1.5) {
      for (let i = 0; i < p.length; i += size) out.push(p.slice(i, i + size));
    } else cur = cur ? cur + "\n" + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

const STOP = new Set("the a an and or of to in on for with is are was were be by at as it its this that from i il lo la le gli un una di da del della e che in per con su si non der die das und ist ein eine von mit zu den dem le les des du et est un une pour dans".split(" "));
function tokens(s) { return (String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2 && !STOP.has(w)); }

/** BM25-style score of each chunk against the query. */
function rankChunks(query, chunks) {
  const q = [...new Set(tokens(query))];
  const docs = chunks.map((c) => tokens(c.text));
  const N = docs.length || 1, avg = docs.reduce((a, d) => a + d.length, 0) / N || 1;
  const df = {}; for (const w of q) df[w] = docs.filter((d) => d.includes(w)).length;
  return chunks.map((c, i) => {
    const d = docs[i], tf = {}; for (const w of d) tf[w] = (tf[w] || 0) + 1;
    let s = 0;
    for (const w of q) {
      if (!tf[w]) continue;
      const idf = Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5));
      s += idf * (tf[w] * 2.2) / (tf[w] + 1.2 * (0.25 + 0.75 * d.length / avg));
    }
    return { ...c, score: s };
  });
}

/** Reads the chosen items and returns the passages most relevant to the question. */
async function read(items, query, { maxChars = 7000, perSource = 3 } = {}) {
  const sources = [], failed = [];
  await Promise.all((items || []).slice(0, 8).map(async (it) => {
    try { sources.push(await readItem(it)); } catch (e) { failed.push({ title: it.title || it.url, error: e.message }); }
  }));
  const all = [];
  for (const s of sources) for (const text of chunkText(s.text)) all.push({ title: s.title, url: s.url, text });
  const ranked = rankChunks(query, all).sort((a, b) => b.score - a.score);
  const picked = [], per = {}; let used = 0;
  for (const c of ranked) {
    if (c.score <= 0 && picked.length >= 2) break;
    if ((per[c.url] || 0) >= perSource) continue;
    if (used + c.text.length > maxChars) continue;
    picked.push({ title: c.title, url: c.url, text: c.text }); per[c.url] = (per[c.url] || 0) + 1; used += c.text.length;
  }
  return { passages: picked, sources: sources.map((s) => ({ title: s.title, url: s.url })), failed };
}

module.exports = { search, read, htmlToText, chunkText, rankChunks, tokens, wikiSearch, wikiPage, braveSearch, searxSearch };
