# ScrittoIA (Standalone App)

A standalone desktop version of ScrittoIA — same core features as the
VSCode extension (chapter outline, lorebook, scene-stage tracking,
Continue Writing / Rewrite Selection, chat, local + hosted AI backends),
but as its own Electron application. No VSCode required to run it.

## Run it in development (from VSCode)

1. Open this folder in VSCode.
2. In the integrated terminal:
   ```
   npm install
   npm start
   ```
   This launches the app in a window immediately — no compile step
   needed (it's plain JS, not TypeScript), so `npm start` is both your
   "build" and "run" during development. Edit any file under `src/` and
   restart with `npm start` to see changes (or use a tool like
   `electron-reload` later if you want hot reload).

## Build a standalone Windows .exe

```
npm run build-win
```

This uses `electron-builder` to produce a portable `.exe` in the `dist/`
folder — a single file you can run without installing anything, no
VSCode or Node required on the machine that runs it.

## Features in this version

- **Dual editor (Italian / English side by side)**: two independent
  editor columns, each with its own Open/Save/Save As and word count —
  built for keeping a translation in sync with the original as you write.
  Click **Split View** in the toolbar to collapse back to a single
  (Italian) column when you don't need both. Both documents auto-reopen
  from where you left off the next time you launch the app.
- Whichever column you last clicked into is the **active pane** — the
  Chapter Outline panel and the **Continue Writing**/**Rewrite
  Selection** buttons always act on that one, so you can work in either
  language without any extra switching.
- **Editor**: plain-text markdown editor, serif font, Prose Mode toggle
  (centers text, adds breathing room) — click "Prose Mode" in the
  toolbar. Applies to both panes at once.
- **Chapter Outline** (left panel): parses `#`/`##`/`###` headings live
  in the active pane's document, shows word count per chapter/scene,
  click to jump.
- **Model picker** (right panel): Local (Ollama) / Anthropic / ChatGPT /
  Grok, each with its own securely stored API key (encrypted via your
  OS's credential store through Electron's `safeStorage`, never stored
  in plain text, never touches the renderer process).
- **Story Memory / Lorebook** and **Current Scene Stage** boxes, exactly
  like the extension — both persist automatically between sessions, and
  are shared across both editor panes (useful since the same characters
  and world facts apply to both language versions).
- **Continue Writing** / **Rewrite Selection** — same prompt structure
  and duplicate-sentence safety net as the VSCode version.
- **Chat panel** — multi-turn conversation with the selected backend,
  lorebook and scene stage included as context automatically.
- **Spellcheck** is language-aware per pane: the Italian column checks
  against a bundled ~60,000-word Italian dictionary (including proper
  handling of elisions like *dell'*, *l'*, *un'*, *c'è*), the English
  column checks against the American-English dictionary — each pane
  always uses the right one automatically, no switching needed.
- All AI requests are made from the **main process**, not the renderer
  — this avoids a common CORS restriction some Ollama versions apply to
  browser-origin requests, and keeps API keys away from any web content
  entirely.

## Long manuscripts (chapter mode)

When a file is longer than about 12,000 words and has chapter headings, ScrittoIA keeps the whole book in memory but shows **one chapter at a time** in the editor, which keeps typing fast at 90,000+ words. Chapters are split at the shallowest heading level that occurs at least twice (`#`, or `##` if the book has one `# Title` followed by `## Chapter` headings).

- Click a chapter or scene in the outline to switch; your edits to the previous chapter are kept automatically.
- The word counter shows the chapter and the whole book. Save, Save As, Export .docx, Import .docx, Commit & Push counts, the outline and search always work on the **entire book**. Search jumps between chapters.
- The chapter you were in is restored when you reopen the app.
- Short files behave exactly as before (the whole text in the editor).

## Translate chapter (Italian to English)

The **Translate chapter ⇠ IT** button in the English toolbar translates the Italian chapter you are in (the one on screen in chapter mode, otherwise the one around the cursor) into American English and puts it in the English pane.

- The chapter is translated in chunks of whole paragraphs (about 350 words with a local model, 700 with a cloud model). Each chunk sees the previous passage and its translation for continuity. Progress shows in the status bar, and each finished chunk appears in the English pane right away.
- The English chapter is matched by its heading: an existing chapter with the same heading is replaced; otherwise the new one is inserted in book order. Italics (`*...*`), headings and paragraph breaks are kept.
- The prompt asks for a literal, faithful translation with curly quotes and American punctuation. Only the "FIXED SPELLINGS" section of the lorebook (or the first 2,000 characters if there is no such section) is sent with each chunk, which keeps cost down.
- Click the button again to stop; the parts already translated stay. If a chunk comes back much shorter or longer than its source, a warning asks you to check it.
- Do not edit the English pane while it translates. Use **Save** afterwards (Save As if the English pane has no file yet).

### Translation Brief and chat access to the manuscript

- **Translation Brief** (right panel, below the lorebook) holds your standing instructions for translating: faithful and literal, keep the dread, no AI-isms, plain American English, and so on. It starts with a default text you can edit freely; it is saved with your settings and sent with every translated chunk. The app also adds a one-line voice reminder from the chapter title (LOG = Kaspar's Log, ITERATION, CYCLE, the 1428 fragments, THE + noun = Nora chapter).
- **Chat reads** (dropdown above the chat box): the chat can read nothing, the active pane's current chapter, the Italian chapter, the English chapter, or both. If you have text selected in a pane, the selection is sent instead of the whole chapter. Long chapters are cut to the part around your cursor (about 10,000 characters in total with a local model, 30,000 with a cloud model). Use "both" to ask things like "does the English match the Italian here?".

## Word (.docx) Import / Export

Each pane has **Import .docx** and **Export .docx** buttons.

- **Import** converts a Word file to markdown: Heading 1-3 (and Title) become `#`/`##`/`###`, italic becomes `*italic*`, bold becomes `**bold**`, and punctuation (curly quotes, dashes, ellipses, accents) is kept as is. Underline, colors, fonts, images, tables, comments and tracked changes are dropped. The text lands in the pane as unsaved content: use **Save As** to store it as .md; the original .docx is never touched.
- **Export** builds a new .docx from the pane: real Word Heading 1-3 styles, real italic and bold, Times New Roman 12pt, justified paragraphs with a first-line indent, and `* * *` / `---` lines as centered scene breaks. Word's Navigation pane and Amazon KDP's chapter detection both pick up the headings.
- It always writes a fresh file; it does not edit an existing .docx in place.

## Model list stays current

The model field is a dropdown fed live by the provider (Anthropic, OpenAI and xAI `/models` endpoints; Ollama's installed models for the local option). It refreshes when you switch provider, after saving a key, at startup, and with the ↻ button, so new releases appear without an app update. You can still type any model name by hand, and the hint warns if your saved model is no longer offered.

## Local model setup

Same as before — install [Ollama](https://ollama.com), pull/fix a model
(e.g. your existing `rocinante-fixed`), make sure `ollama serve` is
running, and the app talks to it at `http://localhost:11434` by default.

## Spellcheck (American English) + double-space detection

Same idea as MS Word's red underline — purely visual, nothing is
auto-corrected. Words not in the bundled ~370K-word American-English
dictionary get a red wavy underline; two-or-more spaces between words get
an orange one (useful for a sticky/double-typing keyboard key).

- **Right-click a flagged word** → "Add to Dictionary" to stop it being
  flagged, remembered across sessions.
- Names already in your **Story Memory / Lorebook** box are automatically
  excluded, same as the extension.
- Toggle it off entirely with the **Spellcheck** button in the toolbar.
- Implemented as a transparent overlay behind the editor (a plain
  `<textarea>` has no native squiggly-underline support), so the real
  text you see and type is always the textarea's own — the overlay only
  contributes the underline marks.

## Commit & Push

Click **Commit & Push…** in the toolbar to save your progress to git:

1. The first time, you'll be asked to pick a **project folder** — the
   folder containing your manuscript files (it's remembered after that;
   change it anytime via the **Change…** button in the dialog).
2. Pick a **label** (Draft, Revision, Milestone, Backup, or none) and
   optionally type a **comment**.
3. ScrittoIA builds a commit message combining the timestamp, both
   panes' current word counts, the label, and your comment, then runs
   `git add -A`, `git commit`, and `git push` in that folder.

Notes:
- If the folder isn't a git repository yet, it offers to run `git init`
  for you first.
- If there's no remote configured, it commits locally and tells you push
  was skipped, rather than failing.
- If push fails (e.g. no network), the commit itself still succeeds
  locally — you'll see the push error, but nothing is lost.
- Needs `git` installed and on your system PATH.

## Closing with unsaved changes

If either pane has edits that haven't been saved to disk when you close
the app, you'll be asked what to do: **Save & Close** (saves both dirty
panes, prompting for a location first if a pane was never saved),
**Discard** (closes without saving), or **Cancel** (keeps the app open).
Nothing is ever silently lost.

## Pull Latest

Click **Pull Latest** to run `git pull` in your project folder — useful
if you edit the manuscript elsewhere (e.g. on an iPad via an app like
Working Copy) and want to bring those changes into ScrittoIA.

- If either pane's open file changed as a result of the pull, it's
  reloaded automatically.
- If you have **unsaved edits** in a pane whose file also changed on
  disk, ScrittoIA asks before overwriting them — your in-progress work
  is never silently discarded.
- If the pull results in a merge conflict, ScrittoIA reports it and
  leaves the files as git left them; resolve the conflict manually
  (e.g. in Working Copy or a terminal) before continuing.

## Not yet ported from the VSCode extension

To keep this in scope for one pass, one extension feature isn't in here
yet — happy to add it if useful:
- "Open in full editor" for the lorebook (less needed here since the
  lorebook box can just be resized bigger directly)

## Project structure

```
src/
  main.js        — Electron main process: window, file dialogs, IPC
  preload.js      — secure bridge exposing window.scrittoia to the renderer
  backends.js      — AI provider logic (Ollama/Anthropic/OpenAI/Grok)
  gitCommit.js     — git add/commit/push logic
  renderer/
    index.html     — UI layout
    style.css       — styling
    renderer.js     — UI logic, outline parsing, word count, AI calls
    spellcheck.js    — dictionary loading, misspelling/emphasis detection
    dictionary/       — bundled English + Italian word lists
```
