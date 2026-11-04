// DOCX <-> Markdown conversion. Supports only: headings, bold, italic, paragraphs.
const mammoth = require("mammoth");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
} = require("docx");

const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
const decode = (s) =>
  s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (m) => ENT[m])
   .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
   .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

function inlineToMd(html) {
  let s = html.replace(/<br\s*\/?>/g, "\n");
  // Merge adjacent same-type runs so "<em>a</em><em>b</em>" -> one span
  s = s.replace(/<\/(strong|em)><\1>/g, "");
  // Move leading/trailing spaces outside the markers (markdown needs tight markers)
  const wrap = (tag, mark) => {
    s = s.replace(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"), (_, inner) => {
      const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
      return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
    });
  };
  wrap("strong", "**");
  wrap("em", "*");
  s = s.replace(/<[^>]+>/g, "");
  s = decode(s);
  // *** collisions from nested bold+italic are valid (***text***)
  return s;
}

async function docxToMarkdown(buffer) {
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Subtitle'] => h2:fresh",
        "b => strong",
        "i => em",
        "u => span", // underline dropped
      ],
    }
  );
  const out = [];
  // Leftmost match wins, so a <tr> or <li> swallows its inner <p>/<td> content.
  const re = /<(h[1-6]|p|li|tr)>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[1];
    if (tag === "tr") {
      // Table row -> one line, cells separated by " | "
      const cells = m[2].split(/<\/t[hd]>/).map((c) => inlineToMd(c.replace(/<\/?p>/g, " ")).trim().replace(/\s+/g, " ")).filter(Boolean);
      if (cells.length) out.push(cells.join(" | "));
      continue;
    }
    const text = inlineToMd(m[2].replace(/<\/?(p|ul|ol)>/g, tag === "li" ? " " : "")).trim();
    if (!text) continue;
    if (tag[0] === "h") out.push("#".repeat(Math.min(+tag[1], 3)) + " " + text.replace(/\*\*/g, ""));
    else if (tag === "li") out.push("- " + text.replace(/\s+/g, " "));
    else out.push(text);
  }
  return out.join("\n\n") + "\n";
}

function runsFromInline(text, base = {}) {
  const runs = [];
  const re = /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let last = 0, m;
  const push = (t, o) => { if (t) runs.push(new TextRun({ text: t, ...base, ...o })); };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index), {});
    if (m[2] !== undefined) push(m[2], { bold: true, italics: true });
    else if (m[3] !== undefined) push(m[3], { bold: true });
    else push(m[4], { italics: true });
    last = m.index + m[0].length;
  }
  push(text.slice(last), {});
  return runs.length ? runs : [new TextRun({ text: "", ...base })];
}

async function markdownToDocx(md) {
  const FONT = "Times New Roman";
  const children = [];
  let afterHeading = true;
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const lvl = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][h[1].length - 1];
      children.push(new Paragraph({
        heading: lvl,
        spacing: { before: 360, after: 240 },
        children: runsFromInline(h[2], { font: FONT, bold: true }),
      }));
      afterHeading = true;
      continue;
    }
    if (/^(\*\s*\*\s*\*|-{3,}|\*{3,})$/.test(line)) {
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 240, after: 240 },
        children: [new TextRun({ text: "* * *", font: FONT })],
      }));
      afterHeading = true;
      continue;
    }
    children.push(new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      indent: afterHeading ? undefined : { firstLine: 567 },
      spacing: { line: 276 },
      children: runsFromInline(line, { font: FONT }),
    }));
    afterHeading = false;
  }
  const doc = new Document({
    styles: {
      default: { document: { run: { font: FONT, size: 24 } } },
      paragraphStyles: [1, 2, 3].map((n) => ({
        id: `Heading${n}`, name: `heading ${n}`, basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, bold: true, size: [36, 30, 26][n - 1], color: "000000" },
      })),
    },
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}

module.exports = { docxToMarkdown, markdownToDocx };
