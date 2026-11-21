// ---------- shared elements (outside the dual editor panes) ----------
const splitViewBtn = document.getElementById("splitViewBtn");
const searchBtn = document.getElementById("searchBtn");
const searchBar = document.getElementById("searchBar");
const searchInput = document.getElementById("searchInput");
const searchCount = document.getElementById("searchCount");
const searchPrevBtn = document.getElementById("searchPrevBtn");
const searchNextBtn = document.getElementById("searchNextBtn");
const searchCloseBtn = document.getElementById("searchCloseBtn");
const commitPushBtn = document.getElementById("commitPushBtn");
const pullBtn = document.getElementById("pullBtn");
const commitModalOverlay = document.getElementById("commitModalOverlay");
const commitFolderPathEl = document.getElementById("commitFolderPath");
const changeFolderBtn = document.getElementById("changeFolderBtn");
const commitLabelEl = document.getElementById("commitLabel");
const commitCommentEl = document.getElementById("commitComment");
const commitPreviewEl = document.getElementById("commitPreview");
const commitCancelBtn = document.getElementById("commitCancelBtn");
const commitConfirmBtn = document.getElementById("commitConfirmBtn");
const commitStatusEl = document.getElementById("commitStatus");
const editorPaneEl = document.getElementById("editor-pane");
const spellCheckBtn = document.getElementById("spellCheckBtn");
const proseModeBtn = document.getElementById("proseModeBtn");
const outlineList = document.getElementById("outline-list");
const totalWordsEl = document.getElementById("total-words");
const statusEl = document.getElementById("status");

const providerEl = document.getElementById("provider");
const apiKeySection = document.getElementById("apiKeySection");
const apiKeyInput = document.getElementById("apiKeyInput");
const apiKeyStatus = document.getElementById("apiKeyStatus");
const saveKeyBtn = document.getElementById("saveKeyBtn");
const modelNameInput = document.getElementById("modelNameInput");
const modelHint = document.getElementById("modelHint");

const memoryEl = document.getElementById("memory");
const sceneStageEl = document.getElementById("sceneStage");
const translationBriefEl = document.getElementById("translationBrief");
const chatSeesEl = document.getElementById("chatSees");

const DEFAULT_TRANSLATION_BRIEF = `Translate as literally as natural English allows: keep the sentence order, rhythm, repetitions, fragments and the author's punctuation (dashes, ellipses, short sentences).
Keep the dread. The horror comes from quiet, clinical understatement: do not explain, soften or add anything the Italian leaves unsaid. Keep sensory and bodily detail exact and concrete; never generalize it.
Avoid AI-isms and stock phrasing: no "a testament to", "tapestry", "shiver down her spine", "little did she know", "couldn't help but", no filler hedges ("somehow", "seemed to", "almost") unless the Italian has them. Do not add adjectives, similes, transitions or summarizing sentences.
Plain, concrete American English. Match the narrator's register for the chapter type. If the Italian is awkward on purpose, keep it awkward; do not over-polish.
Keep *italics* (Elara's voice) and all headings. Leave Swiss German, French and patois lines unchanged.`;

/** Short voice reminder derived from the chapter title (the book's naming scheme). */
function chapterKindHint(title) {
  const t = (title || "").replace(/^#+\s*/, "").trim().toUpperCase();
  if (/^LOG \d/.test(t)) return "A Log by Kaspar: first person, retrospective, clinical and sceptical, an engineer explaining. Keep it precise and dry.";
  if (/^ITERATION \d/.test(t)) return "An Iteration by Kaspar: first person, fractured and short. Keep the fragments and breaks exactly.";
  if (/^CYCLE \d/.test(t)) return "A Cycle: third person, past, Nora and Kaspar's life together before La Source.";
  if (/^(LE SONGE|L'AVEU|LE CACHOT|LE VERGER|LA CENDRE)$/.test(t)) return "A fragment from 1428: third person, past, the demon narrator (never revealed); short, stark, ritual. Keep the one Old French word exactly as written.";
  if (/^THE /.test(t)) return "A Nora chapter: third person, past, a cool observing narrator; keep the one detail that knows more than the scene.";
  return "";
}
const instructionEl = document.getElementById("instruction");
const generateBtn = document.getElementById("generateBtn");
const rewriteBtn = document.getElementById("rewriteBtn");

const chatHistoryEl = document.getElementById("chatHistory");
const chatInputEl = document.getElementById("chatInput");
const chatSendBtn = document.getElementById("chatSendBtn");

let chatHistory = [];
let personalDictionaryList = [];
let modelOverrides = {};
let keyStatus = {};
let outlineDebounce = null;
let memoryDebounce = null;

const PROVIDER_LABELS = {
  local: "Local model (Ollama)",
  anthropic: "Anthropic (Claude)",
  openai: "ChatGPT (OpenAI)",
  grok: "Grok (xAI)",
};

const DEFAULT_MODELS = {
  local: "rocinante-fixed",
  anthropic: "claude-sonnet-4-6",
  openai: "gpt-4o",
  grok: "grok-4",
};

function countWords(text) {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Finds the [startLine, endLine] (inclusive) of the paragraph containing
    cursorIndex -- a paragraph is any run of non-blank lines. Used for
    Prose Mode's paragraph focus (dimming everything else). Takes an
    already-split lines array so callers that already have one (the
    incremental patch path) don't pay for a second full-document split
    on every keystroke. */
function getParagraphRangeFromLines(lines, cursorIndex) {
  let offset = 0;
  let cursorLine = lines.length - 1;
  for (let i = 0; i < lines.length; i++) {
    const lineEnd = offset + lines[i].length;
    if (cursorIndex <= lineEnd) { cursorLine = i; break; }
    offset = lineEnd + 1;
  }
  let start = cursorLine;
  while (start > 0 && lines[start - 1].trim() !== "") start--;
  let end = cursorLine;
  while (end < lines.length - 1 && lines[end + 1].trim() !== "") end++;
  return { start, end };
}

function getParagraphRange(text, cursorIndex) {
  return getParagraphRangeFromLines(text.split("\n"), cursorIndex);
}

// ---------- shared misspelling context menu (used by both panes) ----------
const contextMenu = document.createElement("div");
contextMenu.id = "spell-context-menu";
contextMenu.style.cssText =
  "position:fixed; display:none; background:#2d2d2d; border:1px solid #3c3c3c; border-radius:4px; padding:4px 0; z-index:100; font-size:0.85em; box-shadow:0 2px 8px rgba(0,0,0,0.4);";
document.body.appendChild(contextMenu);
function hideContextMenu() { contextMenu.style.display = "none"; }
document.addEventListener("click", hideContextMenu);

function showContextMenu(e, word, onAdd) {
  contextMenu.innerHTML = "";
  const item = document.createElement("div");
  item.textContent = `Add "${word}" to Dictionary`;
  item.style.cssText = "padding:6px 12px; cursor:pointer; white-space:nowrap;";
  item.addEventListener("mouseenter", () => (item.style.background = "#3a3a3a"));
  item.addEventListener("mouseleave", () => (item.style.background = "transparent"));
  item.addEventListener("click", () => { onAdd(); hideContextMenu(); });
  contextMenu.appendChild(item);
  contextMenu.style.left = `${e.clientX}px`;
  contextMenu.style.top = `${e.clientY}px`;
  contextMenu.style.display = "block";
}

// ---------- dedup safety net for continue-mode echo ----------
function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}
function levenshtein(a, b) {
  const dp = Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[b.length];
}
function similarity(a, b) {
  const na = a.toLowerCase().trim(), nb = b.toLowerCase().trim();
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  if (!maxLen) return 1;
  return 1 - levenshtein(na, nb) / maxLen;
}
function stripEchoedOverlap(context, generated) {
  const genSentences = splitSentences(generated.trimStart());
  const ctxSentences = splitSentences(context.trim());
  if (!genSentences.length || !ctxSentences.length) return generated;
  for (let c = Math.min(2, ctxSentences.length); c >= 1; c--) {
    const ctxTail = ctxSentences.slice(-c).join(" ");
    for (let g = Math.min(2, genSentences.length); g >= 1; g--) {
      const genHead = genSentences.slice(0, g).join(" ");
      if (similarity(ctxTail, genHead) >= 0.82) {
        return genSentences.slice(g).join(" ").replace(/^[\s.,;:]+/, "");
      }
    }
  }
  return generated;
}

function flashStatus(msg) { statusEl.textContent = msg; }

// ---------- chapter-at-a-time editing for long manuscripts ----------
// A book of ~90K words in one textarea + backdrop makes every keystroke slow.
// Above SEGMENT_MIN_WORDS the pane keeps the WHOLE book in memory (pane.doc)
// but puts only the current chapter into the editor. Save, Export, search,
// outline, word totals and commit counts all work on the whole book.
const SEGMENT_MIN_WORDS = 12000;

/** Start offsets of each chapter segment, or null if the text has no usable
    chapter structure. The chapter level is the shallowest heading level
    (#, ##, ###) that occurs at least twice, so "# Title" + many "## Chapter"
    still splits per chapter. Text before the first chapter is its own segment. */
function chapterStarts(text) {
  const heads = [];
  const re = /^(#{1,3})[ \t]+\S/gm;
  let m;
  while ((m = re.exec(text))) heads.push({ level: m[1].length, idx: m.index });
  let level = 0;
  for (let L = 1; L <= 3; L++) {
    if (heads.filter((h) => h.level === L).length >= 2) { level = L; break; }
  }
  if (!level) return null;
  const starts = heads.filter((h) => h.level <= level).map((h) => h.idx);
  if (starts[0] > 0) starts.unshift(0);
  return starts;
}

// ---------- Pane: one editor column (Italian or English) ----------
class Pane {
  constructor(sectionEl, id) {
    this.id = id;
    this.section = sectionEl;
    this.editor = sectionEl.querySelector(".editor");
    this.backdrop = sectionEl.querySelector(".editor-backdrop");
    this.fileLabelEl = sectionEl.querySelector(".fileLabel");
    this.wordCountEl = sectionEl.querySelector(".wordCount");
    this.labelEl = sectionEl.querySelector(".col-label");
    this.filePath = null;
    this.doc = null; // whole book while in chapter mode (null = editor holds everything)
    this.segStart = 0; // where the editor's text begins inside this.doc
    this.segEnd = 0; // where it ended when the segment was loaded
    this.outsideWords = 0; // words in the rest of the book (not in the editor)
    this.lastKnownDiskContent = null; // used to detect unsaved edits before a pull overwrites the file
    this.spellDebounce = null;
    this.persistDebounce = null;
    this.prevLines = null; // cache for incremental fast-path diffing (also see prevText)
    this.prevText = ""; // raw text cache, cheaper to diff than an array of thousands of line-strings
    this.prevFocusRange = null; // cache for dimming-only patches (cursor moved, text didn't)
    this.heightSyncRAF = null; // coalesces the layout-forcing height read to once per frame

    this.editor.addEventListener("focus", () => setActivePane(this));
    this.editor.addEventListener("input", () => this.onInput());
    this.editor.addEventListener("keyup", () => { this.updateWordCount(); this.updateHighlight(true); this.scheduleFullRecheck(); });
    this.editor.addEventListener("click", () => { this.updateWordCount(); this.updateHighlight(true); this.scheduleFullRecheck(); });
    this.editor.addEventListener("contextmenu", (e) => this.onContextMenu(e));
    this.labelEl.addEventListener("click", () => switchToPane(this));

    sectionEl.querySelector('[data-action="open"]').addEventListener("click", () => this.open());
    sectionEl.querySelector('[data-action="save"]').addEventListener("click", () => this.save());
    sectionEl.querySelector('[data-action="saveAs"]').addEventListener("click", () => this.saveAs());
    sectionEl.querySelector('[data-action="importDocx"]').addEventListener("click", () => this.importDocx());
    sectionEl.querySelector('[data-action="exportDocx"]').addEventListener("click", () => this.exportDocx());
    const trBtn = sectionEl.querySelector('[data-action="translateChapter"]');
    if (trBtn) trBtn.addEventListener("click", () => translateCurrentChapter(trBtn));
  }

  /** Debounced full recheck (dictionary scan) shared by typing, clicking,
      and keyboard navigation -- whichever triggers it last within 500ms
      wins, so rapid activity coalesces into a single eventual full pass
      instead of one per event. */
  scheduleFullRecheck() {
    if (this.spellDebounce) clearTimeout(this.spellDebounce);
    this.spellDebounce = setTimeout(() => this.updateHighlight(false), 500);
  }

  onInput() {
    this.updateHighlight(true); // instant: text + heading colors + focus dimming
    this.updateWordCount();
    if (activePane === this) {
      if (outlineDebounce) clearTimeout(outlineDebounce);
      outlineDebounce = setTimeout(renderOutline, 400);
    }
    this.scheduleFullRecheck();
    if (this.persistDebounce) clearTimeout(this.persistDebounce);
    this.persistDebounce = setTimeout(persistState, 800);
  }

  updateWordCount() {
    const selStart = this.editor.selectionStart, selEnd = this.editor.selectionEnd;
    const here = countWords(this.editor.value);
    const book = this.doc === null ? here : this.outsideWords + here;
    const scope = this.doc === null ? " words" : " words in chapter";
    const tail = this.doc === null ? "" : ` · book ${book.toLocaleString()}`;
    if (selEnd > selStart) {
      const selected = countWords(this.editor.value.slice(selStart, selEnd));
      this.wordCountEl.textContent = `${selected.toLocaleString()} / ${here.toLocaleString()}${scope}${tail}`;
    } else {
      this.wordCountEl.textContent = `${here.toLocaleString()}${scope}${tail}`;
    }
  }

  /** The whole text of the pane (the entire book, not just the visible chapter). */
  fullText() {
    return this.doc === null
      ? this.editor.value
      : this.doc.slice(0, this.segStart) + this.editor.value + this.doc.slice(this.segEnd);
  }

  /** Replaces the pane's whole content (open / import / pull / restore).
      Long books load in chapter mode, starting at chapterIdx. */
  setDoc(text, chapterIdx = 0) {
    text = text.replace(/\r\n/g, "\n");
    const starts = countWords(text) > SEGMENT_MIN_WORDS ? chapterStarts(text) : null;
    if (!starts) {
      this.doc = null;
      this.editor.value = text;
      this.prevLines = null;
      this.updateWordCount();
      this.updateHighlight(false);
      return;
    }
    this.showSegment(text, starts, Math.min(Math.max(0, chapterIdx), starts.length - 1));
  }

  showSegment(text, starts, i) {
    this.doc = text;
    this.segStart = starts[i];
    this.segEnd = i + 1 < starts.length ? starts[i + 1] : text.length;
    this.outsideWords = countWords(text.slice(0, this.segStart)) + countWords(text.slice(this.segEnd));
    this.editor.value = text.slice(this.segStart, this.segEnd);
    this.prevLines = null;
    this.editor.parentElement.scrollTop = 0;
    this.updateWordCount();
    this.updateHighlight(false);
  }

  /** Index of the chapter currently in the editor (for remembering position). */
  currentChapterIndex() {
    if (this.doc === null) return 0;
    const starts = chapterStarts(this.fullText());
    if (!starts) return 0;
    let idx = 0;
    starts.forEach((st, i) => { if (st <= this.segStart) idx = i; });
    return idx;
  }

  /** Moves the cursor to a character offset in the WHOLE text, switching
      chapter first if that offset is not in the one being edited. */
  revealOffset(globalOffset, selEndGlobal) {
    if (this.doc !== null &&
        !(globalOffset >= this.segStart && globalOffset <= this.segStart + this.editor.value.length)) {
      const text = this.fullText();
      const starts = chapterStarts(text) || [0];
      let i = 0;
      starts.forEach((st, k) => { if (st <= globalOffset) i = k; });
      this.showSegment(text, starts, i);
    }
    const base = this.doc === null ? 0 : this.segStart;
    const a = globalOffset - base;
    const b = (selEndGlobal === undefined ? globalOffset : selEndGlobal) - base;
    this.editor.focus();
    this.editor.setSelectionRange(a, b);
    const lineIdx = this.editor.value.slice(0, a).split("\n").length - 1;
    const lineEl = this.backdrop.children[lineIdx];
    if (lineEl) lineEl.scrollIntoView({ block: "center" });
  }

  /** Rebuilds the backdrop (visible text layer) and sizes the invisible
      textarea to match it -- measuring the backdrop, not the textarea's
      own scrollHeight, since a plain <div> reflows reliably while a
      <textarea>'s self-measurement can read stale after bulk changes.
      fast=true (typing) patches only the line(s) that actually changed
      instead of rebuilding the whole document's markup -- essential once
      a manuscript is tens of thousands of words, since a full rebuild on
      every keystroke gets slow at that size. fast=false (debounced
      spellcheck, or anything that can affect many lines at once -- prose
      mode toggling, lorebook edits, file load) does a full rebuild, which
      is fine since those happen far less often than keystrokes. */
  updateHighlight(fast) {
    if (!window.ScrittoIASpellcheck) return;
    if (fast && this.prevLines) {
      this.patchChangedLines();
    } else {
      this.rebuildAll(fast);
    }
    this.scheduleHeightSync();
  }

  /** Reading scrollHeight to size the textarea forces the browser to
      finish any pending layout synchronously -- with two ~20K-word
      documents both live in the page (split view), that's measurably
      more expensive than with one hidden via display:none (single
      view), and doing it inline on every keystroke compounds that.
      Deferring it to a rAF, coalesced so rapid keystrokes only pay for
      one recalculation per frame, keeps typing itself off that cost. */
  scheduleHeightSync() {
    if (this.heightSyncRAF) return;
    this.heightSyncRAF = requestAnimationFrame(() => {
      this.heightSyncRAF = null;
      this.editor.style.height = `${this.backdrop.scrollHeight}px`;
    });
  }

  rebuildAll(fast, searchMarks) {
    const lines = this.editor.value.split("\n");
    const proseActive = document.body.classList.contains("prose-mode");
    const focusRange = proseActive ? getParagraphRangeFromLines(lines, this.editor.selectionStart) : null;
    this.backdrop.innerHTML = window.ScrittoIASpellcheck.buildHighlightHtml(
      this.editor.value, memoryEl.value, fast, focusRange, this.id, searchMarks
    );
    this.prevLines = lines;
    this.prevText = this.editor.value;
    this.prevFocusRange = focusRange;
  }

  /** Finds the changed region as a character range (cheap: two scans
      bounded by the edit's position, no allocation of a line array for
      the whole document -- unlike comparing this.prevLines element by
      element, which meant re-splitting the entire text into thousands
      of line-strings on every keystroke regardless of document size).
      Expands that region out to whole-line boundaries, converts only
      that small slice to lines, and patches just those backdrop nodes. */
  patchChangedLines() {
    const newText = this.editor.value;
    const oldText = this.prevText;

    const minLen = Math.min(oldText.length, newText.length);
    let charStart = 0;
    while (charStart < minLen && oldText[charStart] === newText[charStart]) charStart++;
    let oldCharEnd = oldText.length, newCharEnd = newText.length;
    while (
      oldCharEnd > charStart && newCharEnd > charStart &&
      oldText[oldCharEnd - 1] === newText[newCharEnd - 1]
    ) {
      oldCharEnd--; newCharEnd--;
    }

    const proseActive = document.body.classList.contains("prose-mode");

    if (charStart === oldCharEnd && charStart === newCharEnd) {
      // No text actually changed -- pure cursor move (click/arrow keys).
      // Only paragraph-focus dimming might need updating.
      const lines = this.prevLines; // unchanged, safe to reuse
      const focusRange = proseActive ? getParagraphRangeFromLines(lines, this.editor.selectionStart) : null;
      this.patchDimmingOnly(focusRange, lines);
      this.prevText = newText;
      return;
    }

    // Expand to whole-line (paragraph) boundaries -- scanning is bounded
    // by distance to the nearest newline from the edit point, not by
    // total document length.
    const lineStart = oldText.lastIndexOf("\n", charStart - 1) + 1; // same offset valid in both texts (prefix is identical up to charStart)
    let oldLineEnd = oldText.indexOf("\n", oldCharEnd);
    if (oldLineEnd === -1) oldLineEnd = oldText.length;
    let newLineEnd = newText.indexOf("\n", newCharEnd);
    if (newLineEnd === -1) newLineEnd = newText.length;

    // Line index of lineStart = how many newlines precede it. Bounded by
    // the edit's position in the document, same cost class as before,
    // but a tight char scan (no per-line substring allocation) is
    // meaningfully cheaper in practice than Array.split for large texts.
    let startLineIndex = 0;
    for (let i = 0; i < lineStart; i++) {
      if (oldText.charCodeAt(i) === 10) startLineIndex++;
    }
    const oldSlice = oldText.slice(lineStart, oldLineEnd);
    const newSlice = newText.slice(lineStart, newLineEnd);
    const oldSliceLines = oldSlice.split("\n");
    const newSliceLines = newSlice.split("\n");
    const oldEndLineIndex = startLineIndex + oldSliceLines.length;

    // Splice the new slice's lines into the cached array in place of the
    // old ones -- cheaper than re-deriving the whole array, and gives us
    // an up-to-date lines array for both the focus-range lookup below
    // and the next diff's baseline.
    const newLines = this.prevLines.slice(0, startLineIndex)
      .concat(newSliceLines)
      .concat(this.prevLines.slice(oldEndLineIndex));
    const focusRange = proseActive
      ? getParagraphRangeFromLines(newLines, this.editor.selectionStart)
      : null;

    const localFocusRange = focusRange
      ? { start: focusRange.start - startLineIndex, end: focusRange.end - startLineIndex }
      : null;
    const changedHtml = window.ScrittoIASpellcheck.buildHighlightHtml(
      newSlice, memoryEl.value, true, localFocusRange, this.id
    );
    this.replaceLineRange(startLineIndex, oldEndLineIndex, changedHtml);

    this.prevLines = newLines;
    this.prevText = newText;
    this.prevFocusRange = focusRange;
  }

  /** Text didn't change, but the focused paragraph might have (cursor
      moved) -- re-render just the union of the old and new focus ranges
      so their dim state gets toggled, without touching anything else. */
  patchDimmingOnly(focusRange, lines) {
    const prev = this.prevFocusRange;
    const next = focusRange;
    const same = (!prev && !next) || (prev && next && prev.start === next.start && prev.end === next.end);
    if (same) return;

    const bounds = [];
    if (prev) bounds.push(prev.start, prev.end);
    if (next) bounds.push(next.start, next.end);
    if (bounds.length === 0) return;
    const lo = Math.max(0, Math.min(...bounds));
    const hi = Math.min(lines.length - 1, Math.max(...bounds));

    const changedText = lines.slice(lo, hi + 1).join("\n");
    const localFocusRange = next ? { start: next.start - lo, end: next.end - lo } : null;
    const changedHtml = window.ScrittoIASpellcheck.buildHighlightHtml(
      changedText, memoryEl.value, true, localFocusRange, this.id
    );
    this.replaceLineRange(lo, hi + 1, changedHtml);

    this.prevFocusRange = next;
  }

  /** Removes backdrop line-elements in [oldStart, oldEnd) and inserts the
      parsed replacement HTML in their place. */
  replaceLineRange(oldStart, oldEnd, html) {
    const oldChildren = this.backdrop.children;
    const referenceNode = oldChildren[oldEnd] || null;
    for (let i = oldEnd - 1; i >= oldStart; i--) {
      this.backdrop.removeChild(oldChildren[i]);
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    while (template.content.firstChild) {
      this.backdrop.insertBefore(template.content.firstChild, referenceNode);
    }
  }

  resyncHeight() {
    this.editor.style.height = `${this.backdrop.scrollHeight}px`;
  }

  jumpToLine(lineNum) {
    const text = this.fullText();
    let offset = 0;
    for (let i = 0; i < lineNum; i++) {
      const nl = text.indexOf("\n", offset);
      if (nl === -1) break;
      offset = nl + 1;
    }
    this.revealOffset(offset);
  }

  onContextMenu(e) {
    if (!window.ScrittoIASpellcheck?.isEnabled()) return;
    const idx = this.editor.selectionStart;
    const found = window.ScrittoIASpellcheck.wordAtIndex(this.editor.value, idx);
    if (!found) return;
    if (window.ScrittoIASpellcheck.isWordKnown(found.word, memoryEl.value, this.id)) return;
    e.preventDefault();
    showContextMenu(e, found.word, () => {
      personalDictionaryList = window.ScrittoIASpellcheck.addToPersonalDictionary(found.word);
      persistState();
      this.updateHighlight(false);
    });
  }

  async open() {
    const res = await window.scrittoia.openMarkdown();
    if (!res) return;
    this.filePath = res.filePath;
    this.setDoc(res.content);
    this.lastKnownDiskContent = this.fullText();
    this.fileLabelEl.textContent = res.filePath.split(/[\\/]/).pop();
    if (activePane === this) renderOutline();
    persistState();
  }

  /** Imports a .docx as markdown INTO this pane. It is treated as new
      unsaved content (no filePath), so the original .md is never
      overwritten until you choose Save As. */
  async importDocx() {
    const res = await window.scrittoia.importDocx();
    if (!res) return;
    if (res.error) { flashStatus("Import failed: " + res.error); return; }
    if (this.fullText().trim() &&
        !confirm("Replace the current content of this pane with the imported document?")) return;
    this.filePath = null;
    this.setDoc(res.content);
    this.lastKnownDiskContent = "";
    this.fileLabelEl.textContent = res.name + " (imported — use Save As)";
    if (activePane === this) renderOutline();
    persistState();
    flashStatus("Imported " + res.name);
  }

  async exportDocx() {
    const name = this.filePath ? this.filePath.split(/[\\/]/).pop() : "manuscript";
    const res = await window.scrittoia.exportDocx(this.fullText(), name);
    if (!res) return;
    if (res.error) { flashStatus("Export failed: " + res.error); return; }
    flashStatus("Exported " + res.filePath.split(/[\\/]/).pop());
  }

  async save() {
    if (!this.filePath) return this.saveAs();
    const full = this.fullText();
    await window.scrittoia.saveFile(this.filePath, full);
    this.lastKnownDiskContent = full;
    flashStatus(`${this.id.toUpperCase()} saved`);
  }

  async saveAs() {
    const full = this.fullText();
    const savedPath = await window.scrittoia.saveMarkdownAs(full);
    if (savedPath) {
      this.filePath = savedPath;
      this.lastKnownDiskContent = full;
      this.fileLabelEl.textContent = savedPath.split(/[\\/]/).pop();
      persistState();
    }
  }

  /** Silently reloads content from a known path (no dialog) -- used to
      restore both panes automatically on startup. Returns true on success. */
  async loadFromPath(filePath, chapterIdx = 0) {
    const content = await window.scrittoia.readFile(filePath);
    if (content === null) return false;
    this.filePath = filePath;
    this.setDoc(content, chapterIdx);
    this.lastKnownDiskContent = this.fullText();
    this.fileLabelEl.textContent = filePath.split(/[\\/]/).pop();
    return true;
  }

  /** Called after a successful git pull -- re-reads this pane's file from
      disk if it changed. If the editor has unsaved local edits (differs
      from what was last known to be on disk), asks before overwriting
      them rather than silently discarding work. */
  async reloadIfChanged() {
    if (!this.filePath) return;
    let newContent = await window.scrittoia.readFile(this.filePath);
    if (newContent === null) return;
    newContent = newContent.replace(/\r\n/g, "\n");
    if (newContent === this.lastKnownDiskContent) return;

    const hasUnsavedEdits = this.fullText() !== this.lastKnownDiskContent;
    if (hasUnsavedEdits) {
      const overwrite = confirm(
        `${this.id.toUpperCase()}: the pulled version of this file changed, but you have unsaved edits here.\n\nOverwrite your unsaved edits with the pulled version?`
      );
      if (!overwrite) return;
    }

    this.setDoc(newContent, this.currentChapterIndex());
    this.lastKnownDiskContent = newContent;
    if (activePane === this) renderOutline();
  }
}

const paneIT = new Pane(document.querySelector('.editor-col[data-pane="it"]'), "it");
const paneEN = new Pane(document.querySelector('.editor-col[data-pane="en"]'), "en");
let activePane = paneIT;

function setActivePane(pane) {
  updateSingleViewVisibility(pane);
  if (activePane === pane) return;
  activePane = pane;
  renderOutline();
}

/** Switching via a pane's label works even when that pane is hidden in
    single-view mode (no editor to click/focus into) -- makes the two
    labels act like tabs when collapsed. */
function switchToPane(pane) {
  setActivePane(pane);
  pane.editor.focus();
}

/** In single-view mode, shows whichever pane is active and hides the
    other -- in split view this is a no-op (CSS shows both regardless). */
function updateSingleViewVisibility(pane) {
  paneIT.section.classList.toggle("single-visible", pane === paneIT);
  paneEN.section.classList.toggle("single-visible", pane === paneEN);
}

function bothPanes(fn) { fn(paneIT); fn(paneEN); }
async function bothPanesAsync(fn) { await fn(paneIT); await fn(paneEN); }

// ---------- split view ----------
splitViewBtn.addEventListener("click", () => {
  const nowSplit = !splitViewBtn.classList.contains("active");
  splitViewBtn.classList.toggle("active", nowSplit);
  editorPaneEl.classList.toggle("single-view", !nowSplit);
  updateSingleViewVisibility(activePane);
  bothPanes((p) => p.resyncHeight());
});

window.addEventListener("resize", () => bothPanes((p) => p.resyncHeight()));

// ---------- search (word or "exact phrase") in the active pane ----------
let searchMatches = []; // {start, end} in the search pane's absolute text coordinates
let searchCurrentIndex = -1;
let searchPane = null;

function parseSearchQuery(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function updateSearchCount() {
  searchCount.textContent = searchMatches.length
    ? `${searchCurrentIndex + 1}/${searchMatches.length}`
    : (searchInput.value ? "0/0" : "");
}

function lineIndexForOffset(text, offset) {
  return text.slice(0, offset).split("\n").length - 1;
}

/** Shows match `index`: switches chapter if needed (long books), paints the
    highlights for the visible chapter, and puts the cursor on the match. */
function focusSearchMatch(index) {
  if (!searchPane || !searchMatches[index]) return;
  const m = searchMatches[index];
  searchPane.revealOffset(m.start, m.end);
  applySearchHighlight();
  const lineIdx = lineIndexForOffset(searchPane.editor.value, searchPane.editor.selectionStart);
  const lineEl = searchPane.backdrop.children[lineIdx];
  if (lineEl) lineEl.scrollIntoView({ block: "center" });
}

function applySearchHighlight() {
  if (!searchPane) return;
  // Matches are in whole-book coordinates; paint only those inside the chapter on screen.
  const base = searchPane.doc === null ? 0 : searchPane.segStart;
  const len = searchPane.editor.value.length;
  const marks = [];
  searchMatches.forEach((m, i) => {
    if (m.start >= base && m.end <= base + len) {
      marks.push({ start: m.start - base, end: m.end - base, current: i === searchCurrentIndex });
    }
  });
  searchPane.rebuildAll(false, marks);
}

function performSearch() {
  const query = parseSearchQuery(searchInput.value);
  searchPane = activePane;
  searchMatches = [];
  searchCurrentIndex = -1;

  if (query) {
    const text = searchPane.fullText();
    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();
    let idx = 0;
    while (true) {
      const found = lowerText.indexOf(lowerQuery, idx);
      if (found === -1) break;
      searchMatches.push({ start: found, end: found + query.length });
      idx = found + Math.max(1, query.length);
    }
    if (searchMatches.length > 0) searchCurrentIndex = 0;
  }

  updateSearchCount();
  if (searchCurrentIndex >= 0) focusSearchMatch(searchCurrentIndex);
  else applySearchHighlight();
}

function goToSearchMatch(delta) {
  if (searchMatches.length === 0) return;
  searchCurrentIndex = (searchCurrentIndex + delta + searchMatches.length) % searchMatches.length;
  updateSearchCount();
  focusSearchMatch(searchCurrentIndex);
}

function openSearch() {
  searchBar.style.display = "flex";
  searchBtn.classList.add("active");
  searchInput.focus();
  searchInput.select();
  if (searchInput.value) performSearch();
}

function closeSearch() {
  searchBar.style.display = "none";
  searchBtn.classList.remove("active");
  const pane = searchPane;
  searchMatches = [];
  searchCurrentIndex = -1;
  searchPane = null;
  if (pane) pane.updateHighlight(false); // clears the highlight marks
}

searchBtn.addEventListener("click", () => {
  if (searchBar.style.display === "none") openSearch(); else closeSearch();
});
searchInput.addEventListener("input", performSearch);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); goToSearchMatch(e.shiftKey ? -1 : 1); }
  else if (e.key === "Escape") { closeSearch(); }
});
searchNextBtn.addEventListener("click", () => goToSearchMatch(1));
searchPrevBtn.addEventListener("click", () => goToSearchMatch(-1));
searchCloseBtn.addEventListener("click", closeSearch);

document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "f") {
    e.preventDefault();
    openSearch();
  } else if (e.key === "Escape" && searchBar.style.display !== "none") {
    closeSearch();
  }
});

// ---------- spellcheck toggle ----------
spellCheckBtn.addEventListener("click", () => {
  const nowEnabled = !window.ScrittoIASpellcheck.isEnabled();
  window.ScrittoIASpellcheck.setEnabled(nowEnabled);
  spellCheckBtn.classList.toggle("active", nowEnabled);
  bothPanes((p) => p.updateHighlight(false));
  persistState();
});

// ---------- prose mode ----------
proseModeBtn.addEventListener("click", () => {
  document.body.classList.toggle("prose-mode");
  proseModeBtn.classList.toggle("active");
  bothPanes((p) => p.updateHighlight(false)); // also re-measures height at the new (centered) width
});

// lorebook changes can affect which words count as "known" in either
// pane (character/place names), so recheck both, debounced.
memoryEl.addEventListener("input", () => {
  if (memoryDebounce) clearTimeout(memoryDebounce);
  memoryDebounce = setTimeout(() => bothPanes((p) => p.updateHighlight(false)), 300);
});

// ---------- outline (tracks the currently focused pane) ----------
function parseOutline(text) {
  const lines = text.split("\n");
  const headingPattern = /^(#{1,3})\s+(.+?)\s*$/;
  const raw = [];
  lines.forEach((line, i) => {
    const m = headingPattern.exec(line);
    if (m) raw.push({ level: m[1].length, title: m[2], line: i });
  });
  if (raw.length === 0) return [];
  // words-per-line prefix sums: section counts become O(1) (matters at 90K words)
  const prefix = new Array(lines.length + 1);
  prefix[0] = 0;
  for (let i = 0; i < lines.length; i++) prefix[i + 1] = prefix[i] + countWords(lines[i]);

  const nodes = raw.map((h, i) => {
    let endLine = lines.length;
    for (let j = i + 1; j < raw.length; j++) {
      if (raw[j].level <= h.level) { endLine = raw[j].line; break; }
    }
    return { ...h, wordCount: prefix[endLine] - prefix[h.line + 1], children: [] };
  });

  const root = [];
  const stack = [];
  for (const node of nodes) {
    while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop();
    if (stack.length === 0) root.push(node); else stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  return root;
}

function renderOutline() {
  const root = parseOutline(activePane.fullText());
  outlineList.innerHTML = "";
  const total = root.reduce((s, n) => s + n.wordCount, 0);
  totalWordsEl.textContent = total ? `${activePane.id.toUpperCase()} · ${total.toLocaleString()} words` : activePane.id.toUpperCase();

  function renderNode(node, container, isChapter) {
    const div = document.createElement("div");
    div.className = isChapter ? "chapter" : "scene";
    div.innerHTML = `${node.title} <span class="wc">${node.wordCount.toLocaleString()}</span>`;
    div.addEventListener("click", () => activePane.jumpToLine(node.line));
    container.appendChild(div);
    for (const child of node.children) renderNode(child, container, false);
  }
  for (const node of root) renderNode(node, outlineList, true);
}

// ---------- provider / API keys / model ----------
async function refreshKeyStatus() {
  keyStatus = await window.scrittoia.getKeyStatus();
  refreshApiKeySection();
}

function refreshApiKeySection() {
  const provider = providerEl.value;
  if (provider === "local") { apiKeySection.style.display = "none"; } else {
    apiKeySection.style.display = "block";
    apiKeyInput.placeholder = keyStatus[provider] ? "Key saved — paste new to replace" : "Paste API key…";
    apiKeyStatus.textContent = keyStatus[provider] ? "✓ key saved" : "no key saved yet";
  }
  modelNameInput.value = modelOverrides[provider] || DEFAULT_MODELS[provider] || "";
  modelHint.textContent = provider === "local"
    ? "exact tag from 'ollama list' (e.g. rocinante-fixed, magmell)"
    : "model name for this provider's API";
}

/** Fills the model dropdown from the provider's live list. The text field
    below stays editable, so any model name can still be typed. */
const modelSelect = document.getElementById("modelSelect");

async function refreshModelList() {
  const provider = providerEl.value;
  const { models, error } = await window.scrittoia.listModels(provider);
  if (provider !== providerEl.value) return; // user switched meanwhile
  modelSelect.innerHTML = "";
  if (!models.length) {
    modelSelect.style.display = "none";
    modelHint.textContent = error ? `Couldn't load the model list (${error}) — type a model name` : modelHint.textContent;
    return;
  }
  const cur = currentModel();
  const ids = models.map((m) => m.id);
  if (cur && !ids.includes(cur)) {
    const o = document.createElement("option");
    o.value = cur;
    o.textContent = `${cur} (not in provider list)`;
    modelSelect.appendChild(o);
  }
  for (const m of models) {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = m.label !== m.id ? `${m.label} — ${m.id}` : m.id;
    modelSelect.appendChild(o);
  }
  modelSelect.value = cur || models[0].id;
  modelSelect.style.display = "";
  modelHint.textContent = `${models.length} models available — pick one above, or type any name below`;
}

modelSelect.addEventListener("change", () => {
  modelNameInput.value = modelSelect.value;
  modelOverrides[providerEl.value] = modelSelect.value;
  persistState();
});

providerEl.addEventListener("change", () => { refreshApiKeySection(); refreshModelList(); persistState(); });
document.getElementById("refreshModelsBtn").addEventListener("click", refreshModelList);

modelNameInput.addEventListener("input", () => {
  modelOverrides[providerEl.value] = modelNameInput.value.trim();
  if ([...modelSelect.options].some((o) => o.value === modelOverrides[providerEl.value])) {
    modelSelect.value = modelOverrides[providerEl.value];
  }
  persistState();
});

function currentModel() {
  return modelOverrides[providerEl.value] || DEFAULT_MODELS[providerEl.value];
}

saveKeyBtn.addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();
  if (!key) return;
  await window.scrittoia.setApiKey(providerEl.value, key);
  apiKeyInput.value = "";
  await refreshKeyStatus();
  refreshModelList();
  flashStatus(`${PROVIDER_LABELS[providerEl.value]} key saved`);
});

// ---------- book memory (local search over manuscripts, story memory and research notes) ----------
const bookMemOnEl = document.getElementById("bookMemOn");
const bookMemKEl = document.getElementById("bookMemK");
const bookMemModelEl = document.getElementById("bookMemModel");
const bookMemStatusEl = document.getElementById("bookMemStatus");
const bookMemRebuildBtn = document.getElementById("bookMemRebuild");
let researchNotes = "";
let researchCfg = { wiki: ["en"], web: false, searxUrl: "" };
let bookSig = "";

function bookDocs() {
  return [
    { id: "it", label: "Italian manuscript", text: paneIT.fullText() },
    { id: "en", label: "English manuscript", text: paneEN.fullText() },
    { id: "lore", label: "Story memory", text: memoryEl.value },
    { id: "notes", label: "Research notes", text: researchNotes },
  ];
}
function quickSig(docs) {
  let h = 7;
  for (const d of docs) {
    const t = d.text;
    h = (h * 31 + t.length) | 0;
    for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) | 0;
  }
  return String(h);
}
async function syncBook(force) {
  const docs = bookDocs();
  const sig = quickSig(docs) + "|" + bookMemModelEl.value;
  if (!force && sig === bookSig) return true;
  bookMemStatusEl.textContent = "indexing… (the first time can take a minute)";
  const r = await window.scrittoia.bookSync({ docs, model: bookMemModelEl.value.trim() });
  if (!r.ok) { bookMemStatusEl.textContent = "error: " + r.error; return false; }
  bookSig = sig;
  bookMemStatusEl.textContent = `${r.chunks} passages · ${r.mode === "embeddings" ? "semantic search" : "keyword search"}` + (r.warning ? ` — ${r.warning}` : "");
  return true;
}
/** Passages from the author's own book/notes relevant to queryText, formatted for a prompt ("" if off). */
async function bookContext(queryText, excludeTexts) {
  if (!bookMemOnEl.checked) return "";
  try {
    flashStatus("searching your book…");
    if (!(await syncBook(false))) return "";
    const r = await window.scrittoia.bookQuery({
      query: queryText, k: Math.max(1, Math.min(8, parseInt(bookMemKEl.value, 10) || 4)), maxChars: 3600,
      excludeTexts: [memoryEl.value, ...(excludeTexts || [])], model: bookMemModelEl.value.trim(),
    });
    if (!r.ok || !r.passages.length) return "";
    return r.passages.map((p) => `(${p.label}${p.heading ? " — " + p.heading : ""})\n${p.text}`).join("\n\n");
  } catch { return ""; }
}
bookMemOnEl.addEventListener("change", () => { persistState(); if (bookMemOnEl.checked) syncBook(true); else bookMemStatusEl.textContent = ""; });
bookMemKEl.addEventListener("change", persistState);
bookMemModelEl.addEventListener("change", () => { persistState(); bookSig = ""; if (bookMemOnEl.checked) syncBook(true); });
bookMemRebuildBtn.addEventListener("click", () => syncBook(true));

// small, stable surface for the Research dialog (research-ui.js)
window.ScrittoIAHost = {
  provider: () => providerEl.value,
  model: () => currentModel(),
  chat: (opts) => window.scrittoia.chat(providerEl.value, { ...opts, model: currentModel() }),
  selection: () => { const e = activePane.editor; return e.value.slice(e.selectionStart, e.selectionEnd); },
  appendMemory: (text) => {
    memoryEl.value = memoryEl.value.trimEnd() + (memoryEl.value.trim() ? "\n\n" : "") + text;
    memoryEl.dispatchEvent(new Event("input")); persistState();
  },
  getNotes: () => researchNotes,
  setNotes: (v) => { if (v === researchNotes) return; researchNotes = v; bookSig = ""; persistState(); if (bookMemOnEl.checked) syncBook(false); },
  getCfg: () => researchCfg,
  setCfg: (c) => { researchCfg = { ...researchCfg, ...c }; persistState(); },
  flash: (m) => flashStatus(m),
};

// ---------- generate / rewrite (operate on the active pane) ----------
generateBtn.addEventListener("click", async () => {
  const pane = activePane;
  const cursor = pane.editor.selectionStart;
  const context = pane.editor.value.slice(Math.max(0, cursor - 6000), cursor);
  flashStatus("generating…");
  try {
    const retrieved = await bookContext(
      context.slice(-700) + "\n" + instructionEl.value + "\n" + sceneStageEl.value.slice(0, 300), [context]);
    const raw = await window.scrittoia.generate(providerEl.value, {
      mode: "continue",
      retrieved,
      context,
      memory: memoryEl.value,
      sceneStage: sceneStageEl.value,
      instruction: instructionEl.value,
      model: currentModel(),
      maxTokens: 400,
    });
    const result = stripEchoedOverlap(context, raw);
    pane.editor.value = pane.editor.value.slice(0, cursor) + result + pane.editor.value.slice(cursor);
    pane.editor.selectionStart = pane.editor.selectionEnd = cursor + result.length;
    pane.updateWordCount();
    if (activePane === pane) renderOutline();
    pane.updateHighlight(false);
    persistState();
    flashStatus("done");
  } catch (err) {
    flashStatus("error");
    alert(err.message);
  }
});

rewriteBtn.addEventListener("click", async () => {
  const pane = activePane;
  const start = pane.editor.selectionStart, end = pane.editor.selectionEnd;
  if (start === end) { alert("Select the passage to rewrite first."); return; }
  const selectedText = pane.editor.value.slice(start, end);
  const before = pane.editor.value.slice(Math.max(0, start - 3000), start);
  const after = pane.editor.value.slice(end, end + 3000);
  const context = `${before}\n[...passage to rewrite is here...]\n${after}`;
  flashStatus("rewriting…");
  try {
    const retrieved = await bookContext(selectedText.slice(0, 900) + "\n" + instructionEl.value, [context, selectedText]);
    const result = await window.scrittoia.generate(providerEl.value, {
      mode: "rewrite",
      retrieved,
      context,
      memory: memoryEl.value,
      sceneStage: sceneStageEl.value,
      instruction: instructionEl.value,
      model: currentModel(),
      selectedText,
      maxTokens: 400,
    });
    pane.editor.value = pane.editor.value.slice(0, start) + result.trim() + pane.editor.value.slice(end);
    pane.updateWordCount();
    if (activePane === pane) renderOutline();
    pane.updateHighlight(false);
    persistState();
    flashStatus("done");
  } catch (err) {
    flashStatus("error");
    alert(err.message);
  }
});


// ---------- translate the Italian chapter into the English pane ----------
let translating = false;
let translateAbort = false;

const wordsOf = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** The chapter the Italian pane is "in": the chapter on screen in chapter
    mode, otherwise the chapter around the cursor. Returns {title, text}. */
function currentChapterText(pane) {
  let text;
  if (pane.doc !== null) {
    text = pane.editor.value;
  } else {
    const full = pane.editor.value;
    const starts = chapterStarts(full);
    if (!starts) {
      text = full;
    } else {
      const cur = pane.editor.selectionStart;
      let i = 0;
      starts.forEach((st, k) => { if (st <= cur) i = k; });
      text = full.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : full.length);
    }
  }
  text = text.trim();
  const first = text.split("\n")[0];
  return { title: /^#{1,3}\s/.test(first) ? first.trim() : null, text };
}

/** Takes the glossary part of the lorebook for translation (cheaper than
    sending all of it with every chunk). */
function translationGlossary() {
  const mem = memoryEl.value;
  const m = mem.match(/^##\s*FIXED SPELLINGS[^\n]*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/im);
  return m ? m[0].trim() : mem.slice(0, 2000);
}

/** Splits chapter body into chunks of whole paragraphs (~maxWords each). */
function chunkParagraphs(body, maxWords) {
  const paras = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let cur = [], n = 0;
  for (const p of paras) {
    const w = wordsOf(p);
    if (cur.length && n + w > maxWords) { chunks.push(cur.join("\n\n")); cur = []; n = 0; }
    cur.push(p); n += w;
  }
  if (cur.length) chunks.push(cur.join("\n\n"));
  return chunks;
}

/** Puts `block` (a whole chapter, heading included) into `pane`, replacing the
    chapter with the same heading, or inserting it in book order, and shows it. */
function placeChapter(pane, title, block, orderTitles) {
  const text = pane.fullText();
  block = block.trim() + "\n\n";
  let out;
  // Split the English text at headings of the same level as this chapter's
  // heading (or shallower). Works even if it holds just one chapter so far.
  const lvl = title ? title.match(/^#+/)[0].length : 0;
  let segs = [];
  if (lvl && text.trim()) {
    const starts = [];
    const re = /^(#{1,3})[ \t]+\S/gm;
    let m;
    while ((m = re.exec(text))) if (m[1].length <= lvl) starts.push(m.index);
    if (starts.length && starts[0] > 0) starts.unshift(0);
    segs = starts.map((st, i) => {
      const en = i + 1 < starts.length ? starts[i + 1] : text.length;
      const nl = text.indexOf("\n", st);
      return { st, en, head: text.slice(st, nl === -1 || nl > en ? en : nl).trim() };
    });
  }
  if (!text.trim()) {
    out = block;
  } else if (!segs.length) {
    out = text.replace(/\s*$/, "\n\n") + block;
  } else {
    const hit = segs.find((g) => g.head === title);
    if (hit) {
      out = text.slice(0, hit.st) + block + text.slice(hit.en);
    } else {
      const myIdx = orderTitles.indexOf(title);
      const after = myIdx === -1 ? null : segs.find((g) => {
        const k = orderTitles.indexOf(g.head);
        return k !== -1 && k > myIdx;
      });
      out = after ? text.slice(0, after.st) + block + text.slice(after.st)
                  : text.replace(/\s*$/, "\n\n") + block;
    }
  }
  const at = title ? out.indexOf("\n" + title + "\n") + 1 || (out.startsWith(title + "\n") ? 0 : -1) : -1;
  const starts2 = chapterStarts(out);
  const idx = starts2 && at >= 0 ? Math.max(0, starts2.filter((st) => st <= at).length - 1) : 0;
  pane.setDoc(out, idx);
  if (at >= 0) pane.revealOffset(at);
}

async function translateCurrentChapter(btn) {
  if (translating) { translateAbort = true; btn.textContent = "Stopping…"; return; }
  const src = currentChapterText(paneIT);
  if (!src.text) { alert("The Italian pane is empty."); return; }
  const lines = src.text.split("\n");
  const hasHeading = !!src.title;
  const body = (hasHeading ? lines.slice(1) : lines).join("\n").trim();
  const provider = providerEl.value;
  const chunks = chunkParagraphs(body, provider === "local" ? 350 : 700);
  const orderTitles = paneIT.fullText().split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.trim());
  const glossary = translationGlossary();

  translating = true; translateAbort = false;
  btn.textContent = "Stop translation";
  const done = [];
  const suspicious = [];
  try {
    let prevSrc = "", prevDst = "";
    for (let i = 0; i < chunks.length; i++) {
      if (translateAbort) break;
      flashStatus(`translating ${i + 1}/${chunks.length}…`);
      const w = wordsOf(chunks[i]);
      const lastPara = (t) => t.split(/\n{2,}/).slice(-1)[0];
      let out = await window.scrittoia.generate(provider, {
        mode: "translate",
        sourceText: chunks[i],
        previousSource: prevSrc,
        previousTarget: prevDst,
        memory: glossary,
        translationBrief: translationBriefEl.value,
        chapterKind: chapterKindHint(src.title),
        instruction: instructionEl.value,
        model: currentModel(),
        maxTokens: Math.min(4096, Math.ceil(w * 2.4) + 200),
      });
      out = out.replace(/^```[a-z]*\n?|```$/g, "").trim();
      out = out.replace(/^(here('s| is)[^\n]*|sure[^\n]*|translation:?)\n+/i, "").trim();
      const ratio = wordsOf(out) / Math.max(1, w);
      if (ratio < 0.6 || ratio > 1.4) suspicious.push(i + 1);
      done.push(out);
      prevSrc = lastPara(chunks[i]); prevDst = lastPara(out);
      const block = (hasHeading ? src.title + "\n\n" : "") + done.join("\n\n");
      placeChapter(paneEN, src.title, block, orderTitles);
    }
    const stopped = translateAbort;
    flashStatus(stopped ? `stopped after ${done.length}/${chunks.length} parts` : "translation done");
    if (suspicious.length) {
      alert(`Check part${suspicious.length > 1 ? "s" : ""} ${suspicious.join(", ")}: the English length differs a lot from the Italian (text may be cut, added or summarized).`);
    }
  } catch (err) {
    flashStatus("error");
    alert(err.message + (done.length ? `\n\nParts 1–${done.length} were already placed in the English pane.` : ""));
  } finally {
    translating = false; translateAbort = false;
    btn.textContent = "Translate chapter ⇠ IT";
    paneEN.updateWordCount();
    if (activePane === paneEN) renderOutline();
    persistState();
  }
}

// ---------- chat ----------
function renderChat() {
  chatHistoryEl.innerHTML = "";
  for (const msg of chatHistory) {
    const div = document.createElement("div");
    div.className = "chat-msg";
    div.innerHTML = `<span class="role">${msg.role === "user" ? "You" : "Assistant"}</span>${msg.content}`;
    chatHistoryEl.appendChild(div);
  }
  chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;
}

/** Manuscript text the chat is allowed to read (set by the dropdown above the
    chat box): the selection if there is one, otherwise the current chapter,
    cut to a window around the cursor if it is too long for the model. */
function chatManuscriptContext() {
  const mode = chatSeesEl.value;
  if (mode === "none") return "";
  const panes = mode === "both" ? [paneIT, paneEN] : mode === "it" ? [paneIT] : mode === "en" ? [paneEN] : [activePane];
  const total = providerEl.value === "local" ? 10000 : 30000;
  const cap = Math.floor(total / panes.length);
  const out = [];
  for (const pane of panes) {
    const name = pane.id === "it" ? "ITALIAN" : "ENGLISH";
    const sel = pane.editor.value.slice(pane.editor.selectionStart, pane.editor.selectionEnd).trim();
    let text, what, off;
    if (sel) { text = sel; what = "selected passage"; off = 0; }
    else {
      text = currentChapterText(pane).text; what = "current chapter";
      off = Math.min(pane.editor.selectionStart, text.length);
    }
    if (!text) continue;
    let cut = "";
    if (text.length > cap) {
      const start = Math.max(0, Math.min(off - Math.floor(cap / 2), text.length - cap));
      text = text.slice(start, start + cap);
      cut = " — cut to the part around the cursor";
    }
    out.push(`[${name} MANUSCRIPT — ${what}${cut}]\n${text}`);
  }
  return out.join("\n\n");
}

async function sendChat() {
  const text = chatInputEl.value.trim();
  if (!text) return;
  chatHistory.push({ role: "user", content: text });
  renderChat();
  chatInputEl.value = "";
  persistState();

  const systemParts = [
    "You are a writing assistant helping the author think through their novel-in-progress. Answer conversationally and concisely.",
  ];
  if (memoryEl.value.trim()) systemParts.push(`[STORY MEMORY]\n${memoryEl.value.trim()}`);
  if (sceneStageEl.value.trim()) systemParts.push(`[SCENE STAGE]\n${sceneStageEl.value.trim()}`);
  const seen = chatManuscriptContext();
  if (seen) {
    systemParts.push(
      "The author's manuscript text follows. You can read, quote, compare and discuss it; answer questions about it directly."
    );
    systemParts.push(seen);
  }

  try {
    const found = await bookContext(text, [seen || ""]);
    if (found) systemParts.push(`[RELEVANT PASSAGES FROM THE AUTHOR'S BOOK AND RESEARCH NOTES — use them to answer accurately]\n${found}`);
    const reply = await window.scrittoia.chat(providerEl.value, {
      systemPrompt: systemParts.join("\n\n"),
      messages: chatHistory,
      model: currentModel(),
    });
    chatHistory.push({ role: "assistant", content: reply });
    renderChat();
    persistState();
  } catch (err) {
    alert(err.message);
  }
}
chatSendBtn.addEventListener("click", sendChat);
chatInputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });

// ---------- persistence ----------
let projectFolder = null;

function persistState() {
  window.scrittoia.saveState({
    filePathIT: paneIT.filePath,
    filePathEN: paneEN.filePath,
    chapterIT: paneIT.currentChapterIndex(),
    chapterEN: paneEN.currentChapterIndex(),
    memory: memoryEl.value,
    sceneStage: sceneStageEl.value,
    translationBrief: translationBriefEl.value,
    chatSees: chatSeesEl.value,
    researchNotes,
    researchCfg,
    bookMem: { on: bookMemOnEl.checked, k: parseInt(bookMemKEl.value, 10) || 4, model: bookMemModelEl.value },
    provider: providerEl.value,
    chatHistory,
    personalDictionary: personalDictionaryList,
    modelOverrides,
    spellCheckEnabled: window.ScrittoIASpellcheck ? window.ScrittoIASpellcheck.isEnabled() : true,
    projectFolder,
  });
}

sceneStageEl.addEventListener("input", persistState);
translationBriefEl.addEventListener("input", persistState);
chatSeesEl.addEventListener("change", persistState);

// ---------- Commit & Push ----------
function commitTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildCommitMessage() {
  const parts = [commitTimestamp()];
  parts.push(`IT: ${countWords(paneIT.fullText()).toLocaleString()} words, EN: ${countWords(paneEN.fullText()).toLocaleString()} words`);
  if (commitLabelEl.value) parts.push(`[${commitLabelEl.value}]`);
  if (commitCommentEl.value.trim()) parts.push(commitCommentEl.value.trim());
  return parts.join(" | ");
}

function refreshCommitPreview() {
  commitFolderPathEl.textContent = projectFolder || "(not set)";
  commitPreviewEl.textContent = buildCommitMessage();
  commitConfirmBtn.disabled = !projectFolder;
}

async function openCommitModal() {
  if (!projectFolder) {
    projectFolder = await window.scrittoia.selectFolder();
    if (!projectFolder) return; // user cancelled folder selection
    persistState();
  }
  commitStatusEl.textContent = "";
  refreshCommitPreview();
  commitModalOverlay.style.display = "flex";
}

commitPushBtn.addEventListener("click", openCommitModal);

pullBtn.addEventListener("click", async () => {
  if (!projectFolder) {
    projectFolder = await window.scrittoia.selectFolder();
    if (!projectFolder) return;
    persistState();
  }
  flashStatus("pulling…");
  pullBtn.disabled = true;
  try {
    const result = await window.scrittoia.pull(projectFolder);
    switch (result.status) {
      case "pulled":
        await bothPanesAsync((p) => p.reloadIfChanged());
        renderOutline();
        flashStatus("pulled latest changes");
        break;
      case "up-to-date":
        flashStatus("already up to date");
        break;
      case "no-remote":
        flashStatus("error");
        alert("This project folder has no remote configured, so there's nothing to pull from.");
        break;
      case "not-a-repo":
        flashStatus("error");
        alert("This folder isn't a git repository yet -- use Commit & Push first to set one up.");
        break;
      case "conflict":
        flashStatus("error");
        alert("Pull resulted in a merge conflict -- resolve it manually (e.g. in Working Copy or a terminal) before continuing.\n\n" + result.message);
        break;
      case "error":
        flashStatus("error");
        alert("Pull failed: " + result.message);
        break;
    }
  } catch (err) {
    flashStatus("error");
    alert("Pull failed: " + err.message);
  } finally {
    pullBtn.disabled = false;
  }
});
changeFolderBtn.addEventListener("click", async () => {
  const picked = await window.scrittoia.selectFolder();
  if (picked) { projectFolder = picked; persistState(); refreshCommitPreview(); }
});
commitLabelEl.addEventListener("change", refreshCommitPreview);
commitCommentEl.addEventListener("input", refreshCommitPreview);
commitCancelBtn.addEventListener("click", () => { commitModalOverlay.style.display = "none"; });

commitConfirmBtn.addEventListener("click", async () => {
  const message = buildCommitMessage();
  commitStatusEl.textContent = "Working…";
  commitConfirmBtn.disabled = true;
  try {
    const result = await window.scrittoia.commitPush(projectFolder, message);
    switch (result.status) {
      case "committed-pushed":
        commitStatusEl.textContent = "✓ Committed and pushed.";
        setTimeout(() => { commitModalOverlay.style.display = "none"; }, 1200);
        break;
      case "committed-no-remote":
        commitStatusEl.textContent = "✓ Committed locally (no remote configured, so nothing was pushed).";
        setTimeout(() => { commitModalOverlay.style.display = "none"; }, 1800);
        break;
      case "committed-push-failed":
        commitStatusEl.textContent = "Committed locally, but push failed: " + result.message;
        break;
      case "nothing-to-commit":
        commitStatusEl.textContent = "Nothing to commit — no changes since the last commit.";
        break;
      case "cancelled":
        commitStatusEl.textContent = "";
        break;
      case "error":
        commitStatusEl.textContent = `Error during ${result.stage}: ${result.message}`;
        break;
      default:
        commitStatusEl.textContent = "Unexpected result: " + JSON.stringify(result);
    }
  } catch (err) {
    commitStatusEl.textContent = "Error: " + err.message;
  } finally {
    commitConfirmBtn.disabled = false;
  }
});

// ---------- confirm before closing if there are unsaved changes ----------
const closeConfirmOverlay = document.getElementById("closeConfirmOverlay");
const closeConfirmMessage = document.getElementById("closeConfirmMessage");
const closeCancelBtn = document.getElementById("closeCancelBtn");
const closeDiscardBtn = document.getElementById("closeDiscardBtn");
const closeSaveBtn = document.getElementById("closeSaveBtn");

function isDirty(pane) {
  return pane.fullText() !== pane.lastKnownDiskContent;
}

function askBeforeClose(dirtyPanes) {
  const names = dirtyPanes.map((p) => p.labelEl.textContent).join(" and ");
  closeConfirmMessage.textContent = `You have unsaved changes in ${names}. Save before closing?`;
  closeConfirmOverlay.style.display = "flex";

  // Overwrite (not add) handlers each time, so repeated close attempts
  // (e.g. Cancel, then try closing again) don't stack duplicate listeners.
  closeSaveBtn.onclick = async () => {
    closeConfirmOverlay.style.display = "none";
    for (const p of dirtyPanes) await p.save();
    window.scrittoia.confirmClose();
  };
  closeDiscardBtn.onclick = () => {
    closeConfirmOverlay.style.display = "none";
    window.scrittoia.confirmClose();
  };
  closeCancelBtn.onclick = () => {
    closeConfirmOverlay.style.display = "none";
  };
}

window.scrittoia.onBeforeClose(() => {
  const dirtyPanes = [paneIT, paneEN].filter(isDirty);
  if (dirtyPanes.length === 0) {
    window.scrittoia.confirmClose();
    return;
  }
  askBeforeClose(dirtyPanes);
});

async function init() {
  const state = await window.scrittoia.loadState();
  if (state.memory) memoryEl.value = state.memory;
  if (state.sceneStage) sceneStageEl.value = state.sceneStage;
  translationBriefEl.value = typeof state.translationBrief === "string" ? state.translationBrief : DEFAULT_TRANSLATION_BRIEF;
  if (state.chatSees) chatSeesEl.value = state.chatSees;
  if (state.provider) providerEl.value = state.provider;
  if (state.chatHistory) { chatHistory = state.chatHistory; renderChat(); }
  if (state.personalDictionary) personalDictionaryList = state.personalDictionary;
  if (state.modelOverrides) modelOverrides = state.modelOverrides;
  if (state.projectFolder) projectFolder = state.projectFolder;
  if (typeof state.researchNotes === "string") researchNotes = state.researchNotes;
  if (state.researchCfg) researchCfg = { ...researchCfg, ...state.researchCfg };
  if (state.bookMem) {
    bookMemOnEl.checked = !!state.bookMem.on;
    if (state.bookMem.k) bookMemKEl.value = state.bookMem.k;
    if (state.bookMem.model) bookMemModelEl.value = state.bookMem.model;
  }

  await refreshKeyStatus();
  refreshModelList();
  refreshApiKeySection();

  await window.ScrittoIASpellcheck.loadDictionary();
  window.ScrittoIASpellcheck.setPersonalDictionary(personalDictionaryList);
  if (state.spellCheckEnabled === false) {
    window.ScrittoIASpellcheck.setEnabled(false);
    spellCheckBtn.classList.remove("active");
  }

  // Auto-restore both documents from the last session, if they still exist.
  if (state.filePathIT) await paneIT.loadFromPath(state.filePathIT, state.chapterIT || 0);
  if (state.filePathEN) await paneEN.loadFromPath(state.filePathEN, state.chapterEN || 0);

  bothPanes((p) => { p.updateWordCount(); p.updateHighlight(false); });
  updateSingleViewVisibility(activePane);
  renderOutline();
  if (bookMemOnEl.checked) syncBook(false);
}
init();
