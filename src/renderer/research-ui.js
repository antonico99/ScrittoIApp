// Research dialog: search Wikipedia / the web, read the chosen sources, let the writing model turn the
// most relevant passages into short research notes with sources, and save them (searchable by Book Memory).
(function () {
  const api = window.scrittoia;
  const $ = (s, r) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const WIKIS = [["en", "English"], ["it", "Italiano"], ["de", "Deutsch"], ["fr", "Français"]];

  let results = [], passages = [], sources = [], lastQuestion = "";

  function status(root, msg, err) { const el = $("#rsStatus", root); el.textContent = msg || ""; el.className = "rs-status" + (err ? " err" : ""); }

  function notesPrompt(question, lang, ps) {
    const system =
      `You are a research assistant for a novelist. Using ONLY the numbered passages the user provides, write concise, factual research notes that answer the question. ` +
      `Use short bullet points (at most about 180 words in total). Keep concrete names, dates, numbers, places and technical terms. ` +
      `If the passages do not answer part of the question, write "not found in the sources" for that part. Never invent facts. ` +
      `Write the notes in ${lang}. Output only the notes.`;
    const body = ps.map((p, i) => `[${i + 1}] ${p.title}\n${p.text}`).join("\n\n");
    return { system, user: `QUESTION: ${question}\n\nPASSAGES:\n${body}` };
  }

  async function open() {
    if (document.getElementById("rsOverlay")) return;
    const host = window.ScrittoIAHost;
    const cfg = host.getCfg();
    const keyStatus = (await api.getKeyStatus()) || {};
    const root = document.createElement("div");
    root.className = "modal-overlay"; root.id = "rsOverlay";
    root.innerHTML = `
    <div class="modal rs-modal">
      <h3>Research <span class="cv-small" style="opacity:.6">— facts for your story, with sources</span></h3>
      <div class="rs-body">
        <div class="rs-row"><input id="rsQ" type="text" placeholder="What do you need to know? e.g. how were suspected witches held in Valais in 1428?"><button id="rsSearch" style="flex:none">Search</button></div>
        <div class="rs-checks" id="rsSources">
          ${WIKIS.map(([c, n]) => `<label><input type="checkbox" data-wiki="${c}" ${cfg.wiki.includes(c) ? "checked" : ""}>Wikipedia ${n}</label>`).join("")}
          <label><input type="checkbox" id="rsWeb" ${cfg.web ? "checked" : ""}>Web search (needs a Brave key or SearXNG, see Settings below)</label>
        </div>
        <label class="modal-label">Or read web pages directly (one address per line)</label>
        <textarea id="rsUrls" rows="2" placeholder="https://…"></textarea>
        <div id="rsStatus" class="rs-status"></div>
        <div id="rsResults"></div>
        <div class="rs-row" id="rsReadRow" style="display:none">
          <button id="rsRead" class="primary">Read selected and make notes</button>
          <label style="flex:none;display:flex;gap:6px;align-items:center">Notes in
            <select id="rsLang" style="width:auto"><option>English</option><option>Italian</option><option>German</option><option>French</option></select></label>
        </div>

        <h4>Notes</h4>
        <textarea id="rsNotes" rows="9" placeholder="The notes appear here. Edit them freely before saving."></textarea>
        <div id="rsSrcList" class="rs-status"></div>
        <div class="rs-row">
          <button id="rsSave">Save to Research notes</button>
          <button id="rsMem" title="Copy the notes into Story Memory so every prompt includes them (keep it short!)">Also add to Story Memory</button>
          <button id="rsCopy">Copy</button>
        </div>
        <details><summary>Passages the notes are based on</summary><pre id="rsPass"></pre></details>

        <h4>Research notes library <span class="cv-small" style="opacity:.6">(Book Memory searches these automatically when it is on)</span></h4>
        <textarea id="rsLib" rows="8"></textarea>
        <div class="rs-row"><button id="rsLibSave">Save library</button></div>

        <h4>Settings</h4>
        <div class="rs-row"><span style="flex:0 0 150px">Brave Search key</span>
          <input id="rsBrave" type="password" placeholder="${keyStatus.brave ? "saved — paste a new key to replace" : "optional; brave.com/search/api"}"><button id="rsBraveSave" style="flex:none">Save key</button></div>
        <div class="rs-row"><span style="flex:0 0 150px">SearXNG address</span>
          <input id="rsSearx" type="text" value="${esc(cfg.searxUrl || "")}" placeholder="optional, e.g. http://localhost:8080 (JSON output must be enabled)"></div>
        <div class="cv-small" style="opacity:.65;margin-top:6px">Privacy: your search words and the addresses you read are sent over the internet. Your manuscript is never sent to a search engine. If the chosen writing model is a hosted one (Claude, ChatGPT, Grok), the passages are sent to that provider to make the notes; with the local model nothing leaves your computer except the web request.</div>
      </div>
      <div class="modal-buttons"><button id="rsClose">Close</button></div>
    </div>`;
    document.body.appendChild(root);
    $("#rsLib", root).value = host.getNotes();
    const sel = host.selection();
    if (sel && sel.trim().length < 200) $("#rsQ", root).value = sel.trim();

    const saveCfg = () => host.setCfg({
      wiki: [...root.querySelectorAll("[data-wiki]")].filter((x) => x.checked).map((x) => x.dataset.wiki),
      web: $("#rsWeb", root).checked, searxUrl: $("#rsSearx", root).value.trim(),
    });
    root.querySelectorAll("[data-wiki], #rsWeb, #rsSearx").forEach((x) => x.addEventListener("change", saveCfg));

    $("#rsBraveSave", root).addEventListener("click", async () => {
      const k = $("#rsBrave", root).value.trim(); if (!k) return;
      await api.setApiKey("brave", k); $("#rsBrave", root).value = ""; $("#rsBrave", root).placeholder = "saved — paste a new key to replace";
      status(root, "Brave key saved (stored encrypted on this computer).");
    });

    function renderResults() {
      $("#rsResults", root).innerHTML = results.map((r, i) => `
        <div class="rs-result"><input type="checkbox" data-i="${i}" ${r._pick ? "checked" : ""}>
          <div><div class="t">${esc(r.title)}<span class="rs-badge">${r.kind === "wiki" ? "Wikipedia " + r.lang : r.kind === "url" ? "address" : "web"}</span></div>
          <div class="s">${esc(r.snippet || "")}</div><div class="u">${esc(r.url)}</div></div></div>`).join("");
      $("#rsReadRow", root).style.display = results.length ? "" : "none";
      $("#rsResults", root).querySelectorAll("input[data-i]").forEach((c) => c.addEventListener("change", () => { results[+c.dataset.i]._pick = c.checked; }));
    }

    $("#rsSearch", root).addEventListener("click", async () => {
      const q = $("#rsQ", root).value.trim();
      const urls = $("#rsUrls", root).value.split(/\s+/).filter((u) => /^https?:\/\//i.test(u));
      if (!q && !urls.length) { status(root, "Type a question or paste an address.", true); return; }
      saveCfg(); const c = host.getCfg(); lastQuestion = q || "summary of the pages";
      status(root, "Searching…");
      let found = [], errors = [];
      if (q && (c.wiki.length || c.web)) {
        const r = await api.researchSearch({ query: q, wiki: c.wiki, web: c.web, searxUrl: c.searxUrl });
        if (!r.ok) { status(root, r.error, true); return; }
        found = r.results; errors = r.errors || [];
      }
      // pre-select the best 2 per source type
      const cnt = {};
      for (const f of found) { const key = f.kind + (f.lang || ""); cnt[key] = (cnt[key] || 0) + 1; f._pick = cnt[key] <= 2; }
      const direct = urls.map((u) => ({ kind: "url", url: u, title: "", snippet: "", _pick: true }));
      results = [...direct, ...found]; renderResults();
      const head = results.length ? `${results.length} result(s). Tick the ones to read.` : "Nothing found. Try other words or another language.";
      status(root, head + (errors.length ? "\n" + errors.join("\n") : ""), errors.length > 0 && !results.length);
    });
    $("#rsQ", root).addEventListener("keydown", (e) => { if (e.key === "Enter") $("#rsSearch", root).click(); });

    $("#rsRead", root).addEventListener("click", async () => {
      const items = results.filter((r) => r._pick).map((r) => ({ kind: r.kind, title: r.title, url: r.url, lang: r.lang }));
      if (!items.length) { status(root, "Tick at least one source.", true); return; }
      $("#rsRead", root).disabled = true; status(root, "Reading the sources…");
      const r = await api.researchRead({ items, query: lastQuestion });
      if (!r.ok) { status(root, r.error, true); $("#rsRead", root).disabled = false; return; }
      passages = r.passages; sources = r.sources;
      $("#rsPass", root).textContent = passages.map((p, i) => `[${i + 1}] ${p.title}\n${p.text}`).join("\n\n————\n\n");
      const failed = (r.failed || []).map((f) => `• ${f.title}: ${f.error}`).join("\n");
      if (!passages.length) { status(root, "No readable text came back.\n" + failed, true); $("#rsRead", root).disabled = false; return; }
      status(root, `Writing notes with ${host.provider() === "local" ? "the local model" : "the selected model"}…` + (failed ? "\n" + failed : ""));
      try {
        const { system, user } = notesPrompt(lastQuestion, $("#rsLang", root).value, passages);
        const notes = await host.chat({ systemPrompt: system, messages: [{ role: "user", content: user }] });
        $("#rsNotes", root).value = notes;
        $("#rsSrcList", root).textContent = "Sources: " + sources.map((s) => `${s.title} (${s.url})`).join("; ");
        status(root, "Notes ready. Check them against the sources, edit, then save." + (failed ? "\n" + failed : ""));
      } catch (e) { status(root, e.message, true); }
      $("#rsRead", root).disabled = false;
    });

    const entry = () => {
      const notes = $("#rsNotes", root).value.trim(); if (!notes) return "";
      const date = new Date().toISOString().slice(0, 10);
      const src = sources.length ? "\nSources: " + sources.map((s) => `${s.title} <${s.url}>`).join("; ") : "";
      return `## ${lastQuestion || "Note"} (${date})\n${notes}${src}`;
    };
    $("#rsSave", root).addEventListener("click", () => {
      const e = entry(); if (!e) { status(root, "No notes to save.", true); return; }
      const lib = $("#rsLib", root); lib.value = (lib.value.trimEnd() ? lib.value.trimEnd() + "\n\n" : "") + e;
      host.setNotes(lib.value); status(root, "Saved to the research notes library.");
    });
    $("#rsMem", root).addEventListener("click", () => {
      const n = $("#rsNotes", root).value.trim(); if (!n) { status(root, "No notes to add.", true); return; }
      host.appendMemory(`[Research: ${lastQuestion}]\n${n}`); status(root, "Added to Story Memory.");
    });
    $("#rsCopy", root).addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(entry()); status(root, "Copied."); } catch { status(root, "Could not copy.", true); }
    });
    $("#rsLibSave", root).addEventListener("click", () => { host.setNotes($("#rsLib", root).value); status(root, "Library saved."); });
    $("#rsClose", root).addEventListener("click", () => { host.setNotes($("#rsLib", root).value); root.remove(); });
    root.addEventListener("mousedown", (e) => { if (e.target === root) { host.setNotes($("#rsLib", root).value); root.remove(); } });
  }

  window.ScrittoIAResearch = { open, _notesPrompt: notesPrompt };
  const btn = document.getElementById("researchBtn");
  if (btn) btn.addEventListener("click", open);
})();
