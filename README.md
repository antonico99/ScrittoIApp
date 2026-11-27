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

## Cover tool: make a book cover (step by step)

Toolbar → **Cover…**. Two parts: **1 · Artwork** (made by your own computer, offline) and **2 · Layout**
(title, subtitle and author in real fonts, exported at KDP size). Ollama is *not* involved: Ollama writes
text, ComfyUI makes pictures.

### A. One-time setup (about 30 minutes, mostly downloads)
1. **Install ComfyUI.** Download "ComfyUI Desktop" for Windows from comfy.org and install it (or use the
   portable build from the ComfyUI GitHub page). Start it once and let it finish its first-run setup.
2. **Download an image model ("checkpoint").** Good choices for dark gothic horror, painterly style
   (all SDXL, about 6–7 GB, fine on 8 GB VRAM). Find them by name on civitai.com:
   - **Socapunk Dark**: gothic / horror / dystopian scenes (best genre match)
   - **MoonArt Cauldron Mix**: dark art, painterly, cinematic
   - **DreamShaper XL**: safe all-rounder
   - **SDXL base 1.0** (`sd_xl_base_1.0.safetensors`, huggingface.co/stabilityai): plain fallback

   Try two of them with the same prompt and keep the one you like. **Read the licence on each model
   page before selling the book.**
3. **Put the file in ComfyUI's checkpoints folder:** `ComfyUI/models/checkpoints/`
   (ComfyUI Desktop: Settings → shows the models folder; or open the folder from its menu).
   Restart ComfyUI so it sees the file.

### B. Make artwork
1. Start **ComfyUI** and leave it running. Start ScrittoIA, click **Cover…**.
2. Press **Connect**. You should see "Connected — your GPU name — N checkpoint(s) found".
   If it says it can't reach ComfyUI, check the port shown in ComfyUI's window and type the address
   in the box (default `http://127.0.0.1:8188`).
3. Choose your **Checkpoint**. Leave Sampler `dpmpp_2m` / Scheduler `karras` if available
   (otherwise `euler` / `normal`).
4. Edit the **Prompt** (a pyre-at-night prompt is pre-filled). Do not ask for text in the picture;
   lettering is added in step 2. Keep **Size 832×1216**, **Steps 28**, **CFG 5–6.5**.
5. Set **Images** to 3–4 and press **Generate**. The first image is slow (the model loads); the next ones
   are faster. Thumbnails appear below. **Click a thumbnail** to put it on the cover.

### C. Layout (title, author, export)
1. Choose **Cover size** (Kindle 1600×2560, KDP 6×9 front, or 5.5×8.5 front).
2. Edit the Title / Subtitle / Author blocks: text, font, colour, size, position. Fonts must be installed
   on your computer. Use **Top shade / Bottom shade** to keep lettering readable.
3. Move the picture by dragging the cover, zoom with the mouse wheel, fine-tune with the sliders.
4. **Export PNG** (or JPEG). Settings are remembered next time. **Export art only** saves just the picture (no title, author, shading or guides), e.g. as a clean backup.

### D. Use your own picture
- **Upload my picture…** (or drop an image file on the cover). Brightness, contrast, saturation, sepia,
  soften, flip and **Reset picture** are in the Layout section. No ComfyUI needed for these.
- **Edit it with AI (image-to-image):** upload, tick *Edit my picture with AI*, describe the result in the
  prompt, press Generate. **Change strength**: about 0.3 light restyle, 0.55 default, 0.8+ mostly new.
  Click a result and generate again to refine. Needs ComfyUI + checkpoint.
- **Repaint only part of it (masked edit):** press **Paint mask**, paint over the area to change (red),
  describe the new content in the prompt, press **Edit masked area**. Everything outside the red stays
  identical; the result replaces the picture. Eraser / Clear / Invert help.
- **Hands, faces and other small details:** keep **Only the masked area, zoomed in** ticked (default). The app
  cuts out your mask with some surroundings, enlarges it so the model has enough pixels to draw fingers or
  eyes properly, repaints it **Tries** times (each from the same starting picture) and pastes every result
  back at the picture's full resolution. Pick the best thumbnail. The mask stays so you can run it again.
  Tips: press **Reset picture** first; use the checkpoint that made the picture; describe only what is in the
  masked area ("two pale hands resting clasped in the lap of a red linen dress, five fingers each"); put
  "extra fingers, fused fingers, deformed hands" in the negative prompt; Strength 0.6 to 0.8. If fingers keep
  failing, hide the hands in the sleeves instead. Untick the option to repaint the whole picture at model size.
  Strength 0.9 = full repaint of that area. An "inpainting" checkpoint gives cleaner edges, any works.
  Uses the built-in workflow.

**Moving the picture:** drag the cover to move the picture. It never shows borders (it stops at the frame edge), it snaps to the exact centre when you get close, **double-click** the cover or press **Center** to centre it, and the Shift sliders only offer the range that still fills the frame. Zoom in a little to get room to move.

**Status bar:** the bar above the cover preview always shows what the Cover tool is doing: blue with a spinner and a timer while ComfyUI works (with its own **Cancel** button), green when a job is done, red with the error message when something fails. Hover over it to read long messages in full.

**Fonts:** besides the fonts installed in Windows, the app brings its own **Cinzel** (classical capitals based on Roman inscriptions; SIL Open Font License, free for commercial covers, licence in `src/renderer/fonts/Cinzel-OFL.txt`). It is first in the font list and works the same on every computer and in all exports. Type `Cinzel` in the **Back font** field to use it on the back cover too. Cinzel is wider than Georgia, so a title usually needs one size step less.

### Upscale (print-quality resolution)

A picture from ComfyUI (832×1216) or from an online AI (often 800×1280) is fine for a Kindle cover but too small for a paperback. **Upscale** in the cover window makes it 2×, 3× or 4× bigger without changing the picture.

**One-time setup**
1. Download **RealESRGAN_x4plus.pth** (the official Real-ESRGAN model, BSD-3 licence, fine for a book you sell): https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth
2. Put it in `C:\ComfyUI\models\upscale_models`
3. Restart ComfyUI, then press **Connect** in the cover window. The model appears in "Upscale model".
4. Careful with other upscale models: some popular ones (for example 4x-UltraSharp) are licensed for non-commercial use only. Check the licence before using one for a book you sell.

**Every time**
1. Put the picture on the cover (generate, click a thumbnail, or Upload my picture…).
2. Under **Upscale**, leave "3× bigger" for a 6×9 paperback or full wrap (the hint under the button says how many pixels your layout needs). 2× is enough for Kindle.
3. Keep **Add fine painterly detail** ticked for best quality. It upscales, gently repaints the picture at low strength with your checkpoint (it adds real brush and stone texture instead of smooth plastic), then upscales again. Detail strength 0.25 is a good start; lower is more faithful, higher invents more.
4. Press **Upscale picture**. It takes a few minutes. The result appears as a new thumbnail and replaces the picture on the cover. Position, zoom and colour adjustments stay as they were.
5. **Save picture at full size** writes the full-resolution PNG, if you want to keep it.

If the detail pass fails (for example not enough graphics memory), the app automatically falls back to the plain upscale and tells you. Untick the detail option to skip it. If you see an out-of-memory error, choose 2× or close other programs.

Note: every upscaled picture is saved in the thumbnail list, and a 4× picture is a large file. Delete thumbnails you don't need (the × button).

### E. Other models (advanced)
For FLUX GGUF, Qwen-Image etc.: build the workflow in ComfyUI, **Export (API)** it, then in the Cover
dialog set Workflow to *Custom* and choose the .json. Prompt, seed and size are filled in automatically;
write `{{prompt}}` / `{{negative}}` in a text field to choose where. Image-to-image needs a `LoadImage` node.

### Troubleshooting
- *Can't reach ComfyUI*: start it first; check the port/address.
- *No checkpoints listed*: file not in `models/checkpoints`, or ComfyUI not restarted. Press Connect again.
- *Out of memory*: close other GPU programs (stop Ollama's model: `ollama stop <name>`), use a smaller size
  such as 768×1152, or a smaller model.
- *Text or watermark-like marks in the picture*: add them to the Negative prompt; the app already adds
  "text, letters, watermark".
- *Seams in masked edit*: lower Strength a little, or paint a slightly larger area.

### Publishing notes
Check the licence of the model you used. Amazon KDP asks you to disclose AI-generated content when you
publish. This tool exports the front cover only (no spine / back wrap yet).

### What the Cover tool remembers
Closing the Cover window keeps your prompt, negative prompt, all settings and text blocks, the thumbnails
(up to the 40 newest, stored in the app's config folder under `cover-gallery`) and which picture was on the
cover. The × on a thumbnail and **Clear thumbnails** delete them from disk too. The mask and unexported
layout tweaks that were baked into a picture are not separate items; export a PNG to keep a finished cover.

## Paperback full wrap (back cover + spine + front) for KDP

In the Cover window, **Format → Full paperback wrap**. Settings:
1. **Trim size** (6 x 9 by default) and **final page count** (the real count after formatting) and **paper**
   (white / cream / premium colour). The app computes the spine with KDP's formula
   (pages × 0.002252 in white, 0.0025 cream, 0.002347 premium colour) and the full size
   (width = 0.125 + trim + spine + trim + 0.125 in, height = trim + 0.25 in) at 300 DPI.
   The exact numbers are shown under the paper selector; compare them with KDP's cover template.
2. The picture you chose fills the **front** (including bleed). The title and author blocks you set for the
   front are reused: the **spine** shows the title (top) and author (bottom), only if the book has 79+ pages.
3. **Back cover**: tagline, blurb, optional author line. **Back style**: solid colour or blurred artwork.
   **Match back and spine colour to the art** picks a dark tone from your picture. Blank space is left for
   KDP's barcode (bottom right of the back).
4. **Show guides** (preview only, never exported): cyan = trim, green dashed = safe zone, magenta = spine
   edges, white = barcode area. Keep text inside the green lines.
5. **Export PDF (KDP)** makes the print-ready cover PDF at the exact size; PNG/JPEG also work. Upload the
   PDF in KDP as "Upload a cover you already have".

Changing the page count changes the spine and the whole canvas, so set the final page count last, after the
interior is final. Masked edit and image-to-image work on the front picture in this mode too.

**Film grain:** the **Film grain** slider (under Soften) lays fine, fixed noise over the picture before the title is drawn. It hides softness in enlarged pictures and makes dark scenes look more photographic. 10 to 25 is subtle, above 40 is a deliberate vintage look. It is applied to the previews, to PNG/JPEG/PDF exports and to **Export art only**, never to the text, and it is the same on every export. It does not change the picture file itself.

### Separate back-cover picture (for example a Swiss landscape)

1. Switch Format to **Full paperback wrap**, then set **Back style** to **Own picture**.
2. Generate or upload the back picture (it appears as a thumbnail, like any picture). Click its thumbnail so it is the picture on the cover. If it is small, run **Upscale** on it first (3×).
3. Press **Use current picture as back picture**, or **Upload…** to pick a file directly. Then click the front picture's thumbnail again so the front is back on the cover.
4. **Darkness** darkens the back picture so the blurb stays readable (about 0.4 to 0.6 is usual). **Brightness** and **Warmth** (minus = colder, plus = warmer, brown-gold) match its colour to the front. **Blur**, **Zoom** and **Shift** frame it. The spine keeps its own colour.
5. The back picture is stored in the app's settings folder and comes back when you reopen the Cover window. **Remove** deletes it.

## Research (web) and Book Memory (search your own book)

### Research…  (toolbar)
Looks up facts for the story and turns them into short, sourced notes.
1. Type a question (or select a short phrase in the editor first, it is pre-filled) and press **Search**.
   Sources: **Wikipedia** (English / Italian / German / French, no key needed) and optional **Web search**.
   You can also paste web page addresses directly (one per line); no search service is needed for that.
2. Tick the results to read (the best two per source are pre-ticked) and press **Read selected and make notes**.
   The app downloads the pages, picks the passages most relevant to your question and asks the selected
   model (the local model by default) to write short notes **using only those passages**, in English,
   Italian, German or French. "Not found in the sources" is written where the text has no answer.
3. Check the notes against the sources (open *Passages the notes are based on*), edit them, then:
   - **Save to Research notes**: adds them, with sources and date, to the notes library (used by Book Memory), or
   - **Also add to Story Memory**: copies them into the lorebook so every prompt includes them (keep these short; the context window is small).

**Web search setup (optional):** paste a **Brave Search API key** (brave.com/search/api; check their current free
allowance) in Research → Settings, or give the address of your own **SearXNG** server (JSON output enabled).
The key is stored encrypted on your computer, like the AI keys.

**Privacy:** search words and the addresses you read go over the internet. Your manuscript is never sent to a
search engine. With a hosted writing model (Claude, ChatGPT, Grok) the retrieved passages are sent to that
provider to write the notes; with the local model they stay on your computer.
Treat the notes as leads: small models can misread a source, so check anything important.

### Book Memory  (right panel)
The writing model only sees about 8,000 tokens at a time. Book Memory lets it "remember" the rest of your book:
the Italian and English manuscripts, the Story Memory and the research notes are cut into passages and indexed.
When you press **Continue Writing**, **Rewrite Selection** or send a chat message, the app finds the passages most
relevant to what you are doing (the last lines, your instruction, your question) and adds them to the request,
skipping text that is already in it.

Setup:
1. Install the embedding model once:  `ollama pull nomic-embed-text`  (about 270 MB; it runs on the CPU, so it
   does not push the writing model out of the graphics card).
2. Tick **Search my book and notes while writing**. The first indexing of a full book can take a minute or two;
   after that only changed text is re-indexed. **Rebuild** forces a full re-read.
3. **Passages** sets how many are added per request (default 4, about 1,000 tokens).
The status line shows "semantic search" (embeddings working) or "keyword search" (the embedding model is missing
or Ollama is off; it still works, less cleverly). Memory is not used for the chapter translation, which has its
own glossary and continuity text.
