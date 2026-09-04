(function () {
  const COMMON_CONTRACTIONS = [
    "aren't", "can't", "couldn't", "didn't", "doesn't", "don't", "hadn't",
    "hasn't", "haven't", "isn't", "mightn't", "mustn't", "needn't",
    "shan't", "shouldn't", "wasn't", "weren't", "won't", "wouldn't",
    "i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
    "he's", "he'd", "he'll", "she's", "she'd", "she'll",
    "it's", "it'll", "we're", "we've", "we'll", "we'd",
    "they're", "they've", "they'll", "they'd",
    "that's", "that'll", "that'd", "there's", "there'd", "there'll",
    "here's", "what's", "what're", "what'll", "who's", "who'll", "who'd",
    "let's", "o'clock", "ma'am", "y'all", "could've", "would've", "should've",
    "might've", "must've", "ain't", "how's", "when's", "where's", "why's",
  ];

  // dictionaries.en / dictionaries.it -- Sets of known words per language.
  const dictionaries = { en: null, it: null };
  let enabled = true;
  let personalDictionary = new Set(); // shared across both languages

  async function loadWordList(path) {
    const res = await fetch(path);
    const text = await res.text();
    const set = new Set();
    for (const line of text.split("\n")) {
      const w = line.trim().toLowerCase();
      if (w) set.add(w);
    }
    return set;
  }

  async function loadDictionary() {
    const [en, it] = await Promise.all([
      loadWordList("dictionary/words_en_us.txt"),
      loadWordList("dictionary/words_it.txt"),
    ]);
    for (const c of COMMON_CONTRACTIONS) en.add(c);
    dictionaries.en = en;
    dictionaries.it = it;
  }

  function setPersonalDictionary(words) {
    personalDictionary = new Set((words || []).map((w) => w.toLowerCase()));
  }
  function addToPersonalDictionary(word) {
    personalDictionary.add(word.toLowerCase());
    return Array.from(personalDictionary);
  }

  function namesFromLorebook(memoryText) {
    const names = new Set();
    const matches = memoryText.match(/\b[A-Z][A-Za-zà-ÿ'-]{1,}\b/g) || [];
    for (const m of matches) names.add(m.toLowerCase());
    return names;
  }

  // Common Italian elision prefixes (article/preposition + apostrophe),
  // e.g. "dell'acqua", "l'uomo", "un'idea", "c'è" -- these are extremely
  // frequent in ordinary Italian prose and would otherwise all falsely
  // flag, since the word-matching regex keeps the apostrophe attached
  // (correct for English contractions, wrong for Italian elisions).
  const IT_ELISION_PREFIXES = new Set([
    "l'", "d'", "c'", "m'", "t'", "s'", "n'", "un'",
    "dell'", "nell'", "all'", "dall'", "sull'", "quell'", "quest'",
    "bell'", "grand'", "sant'",
  ]);

  function isWordKnown(word, lang, personal, lorebookNames) {
    const dict = dictionaries[lang];
    if (!dict) return true;
    const lower = word.toLowerCase();
    if (dict.has(lower) || personal.has(lower) || lorebookNames.has(lower)) {
      return true;
    }

    if (lang === "en") {
      const suffixes = ["'s", "s'", "'re", "'ve", "'ll", "'d", "n't", "'t"];
      for (const suf of suffixes) {
        if (lower.endsWith(suf) && lower.length > suf.length) {
          const stem = lower.slice(0, -suf.length);
          if (dict.has(stem) || personal.has(stem) || lorebookNames.has(stem)) {
            return true;
          }
        }
      }
    }

    if (lang === "it") {
      const apostropheIdx = lower.indexOf("'");
      if (apostropheIdx > -1) {
        const prefix = lower.slice(0, apostropheIdx + 1);
        const suffix = lower.slice(apostropheIdx + 1);
        if (IT_ELISION_PREFIXES.has(prefix) && suffix) {
          if (dict.has(suffix) || personal.has(suffix) || lorebookNames.has(suffix)) {
            return true;
          }
        }
      }

      // Keyboards without Italian accented keys (e.g. Swiss German) often
      // type a trailing apostrophe instead of an accent -- "perche'"
      // for "perché", "citta'" for "città". Treat that as equivalent to
      // the properly accented word rather than flagging it. Italian
      // accents are essentially always word-final for this pattern, so
      // only the trailing vowel needs checking.
      const vowelApostrophe = /^(.*[aeiou])'$/.exec(lower);
      if (vowelApostrophe) {
        const stem = vowelApostrophe[1];
        const lastVowel = stem[stem.length - 1];
        const base = stem.slice(0, -1);
        const graveMap = { a: "à", e: "è", i: "ì", o: "ò", u: "ù" };
        const candidates = [base + graveMap[lastVowel]];
        if (lastVowel === "e") candidates.push(base + "é"); // e.g. "perché"
        for (const cand of candidates) {
          if (dict.has(cand) || personal.has(cand) || lorebookNames.has(cand)) {
            return true;
          }
        }
      }
    }

    return false;
  }

  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /**
   * Builds the backdrop HTML: the real visible text (with heading colors
   * applied, always cheap), plus misspelled-word/double-space underline
   * marks. Pass fast=true to skip the underline scan entirely (used on
   * every keystroke so typed characters render instantly); the full scan
   * runs shortly after on a debounce and only adds the underlines on top.
   * focusRange = {start, end} (logical line indices, inclusive) dims
   * every line outside that range -- used for Prose Mode's paragraph
   * focus. lang = "en" or "it", selects which dictionary to check against.
   */
  function buildHighlightHtml(text, memoryText, fast, focusRange, lang, searchMarks) {
    const language = lang === "it" ? "it" : "en";
    const lorebookNames = fast ? null : namesFromLorebook(memoryText || "");
    const wordPattern = /[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]*/g;
    const doubleSpacePattern = /(?<=\S)  +(?=\S)/g;
    const headingPattern = /^(#{1,3})\s+/;
    const checkSpelling = !fast && enabled && dictionaries[language];

    function lineToHtml(lineText, extraMarks) {
      const marks = extraMarks ? extraMarks.slice() : [];

      // Emphasis markers are always detected (cheap, no dictionary
      // needed) so *italic* and **bold** get colored instantly while
      // typing, same as headings. Deliberately COLOR only, never
      // font-style/font-weight: changing glyph width would make this
      // line wrap differently in the backdrop than in the invisible
      // textarea underneath, breaking the pixel alignment between them.
      let m;
      const boldPattern = /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/g;
      while ((m = boldPattern.exec(lineText))) {
        marks.push({ start: m.index, end: m.index + m[0].length, cls: "md-bold" });
      }
      const italicPattern = /(?<!\*)\*([^\s*](?:[^*]*[^\s*])?)\*(?!\*)/g;
      while ((m = italicPattern.exec(lineText))) {
        marks.push({ start: m.index, end: m.index + m[0].length, cls: "md-italic" });
      }

      if (checkSpelling) {
        wordPattern.lastIndex = 0;
        while ((m = wordPattern.exec(lineText))) {
          const word = m[0];
          if (word.length < 2) continue;
          if (!isWordKnown(word, language, personalDictionary, lorebookNames)) {
            marks.push({ start: m.index, end: m.index + word.length, cls: "misspell" });
          }
        }
        doubleSpacePattern.lastIndex = 0;
        while ((m = doubleSpacePattern.exec(lineText))) {
          marks.push({ start: m.index, end: m.index + m[0].length, cls: "doublespace" });
        }
      }

      if (marks.length === 0) return escapeHtml(lineText);

      // Overlay all marks' boundaries into segments, each carrying the
      // union of classes that apply to it -- handles overlapping marks
      // correctly (e.g. a misspelled word inside an italicized phrase
      // gets both the color and the underline), unlike a flat non-
      // overlapping span list.
      const points = new Set([0, lineText.length]);
      for (const mk of marks) { points.add(mk.start); points.add(mk.end); }
      const sorted = Array.from(points).sort((a, b) => a - b);

      let html = "";
      for (let i = 0; i < sorted.length - 1; i++) {
        const segStart = sorted[i], segEnd = sorted[i + 1];
        if (segStart >= segEnd) continue;
        const classes = marks
          .filter((mk) => mk.start <= segStart && mk.end >= segEnd)
          .map((mk) => mk.cls);
        const segText = escapeHtml(lineText.slice(segStart, segEnd));
        html += classes.length ? `<span class="${classes.join(" ")}">${segText}</span>` : segText;
      }
      return html;
    }

    const lines = text.split("\n");
    let lineOffset = 0;
    const htmlLines = lines.map((line, idx) => {
      const lineStart = lineOffset;
      const lineEnd = lineOffset + line.length;
      lineOffset = lineEnd + 1; // account for the "\n" this line was split on

      const localSearchMarks = (searchMarks || [])
        .filter((sm) => sm.start < lineEnd && sm.end > lineStart)
        .map((sm) => ({
          start: Math.max(0, sm.start - lineStart),
          end: Math.min(line.length, sm.end - lineStart),
          cls: sm.current ? "search-current" : "search-match",
        }));

      const headingMatch = headingPattern.exec(line);
      let lineHtml = lineToHtml(line, localSearchMarks);
      if (headingMatch) {
        const level = headingMatch[1].length;
        lineHtml = `<span class="heading-${level}">${lineHtml}</span>`;
      }
      if (focusRange && (idx < focusRange.start || idx > focusRange.end)) {
        lineHtml = `<span class="dimmed">${lineHtml}</span>`;
      }
      return lineHtml;
    });

    // Each line becomes its own block element (rather than one giant
    // string joined by "\n") so the renderer can patch just the lines
    // that changed on a keystroke instead of replacing the whole
    // document's worth of markup every time -- essential once a
    // manuscript gets long. Empty lines get an explicit <br> so they
    // still occupy a line's height (an empty block would otherwise
    // collapse to zero height).
    return htmlLines.map((h) => `<div class="bd-line">${h || "<br>"}</div>`).join("");
  }

  function wordAtIndex(text, idx) {
    let start = idx, end = idx;
    const isWordChar = (c) => c && /[A-Za-zÀ-ÿ'-]/.test(c);
    while (start > 0 && isWordChar(text[start - 1])) start--;
    while (end < text.length && isWordChar(text[end])) end++;
    if (start === end) return null;
    return { word: text.slice(start, end), start, end };
  }

  window.ScrittoIASpellcheck = {
    loadDictionary,
    isEnabled: () => enabled,
    setEnabled: (v) => { enabled = v; },
    setPersonalDictionary,
    addToPersonalDictionary,
    buildHighlightHtml,
    wordAtIndex,
    isWordKnown: (word, memoryText, lang) =>
      isWordKnown(word, lang === "it" ? "it" : "en", personalDictionary, namesFromLorebook(memoryText || "")),
  };
})();
