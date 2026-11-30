// Reads a document in the browser (nothing is uploaded anywhere except the text that is sent with your question).
// Supports PDF, DOCX, TXT and MD.

export const MAX_DOC_CHARS = 40000; // per document
export const MAX_TOTAL_DOC_CHARS = 60000; // across a chat
export const ACCEPT = ".pdf,.docx,.txt,.md,.markdown,text/plain,application/pdf";

const clean = (t) => t.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

async function readPdf(file) {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = "";
  let pagesRead = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    let line = "";
    const lines = [];
    content.items.forEach((it) => {
      line += it.str;
      if (it.hasEOL) { lines.push(line); line = ""; } else line += " ";
    });
    if (line.trim()) lines.push(line);
    text += lines.join("\n") + "\n\n";
    pagesRead = i;
    if (text.length > MAX_DOC_CHARS) break;
  }
  return { text, pages: pdf.numPages, pagesRead };
}

async function readDocx(file) {
  const mammoth = await import("mammoth/mammoth.browser.js");
  const api = mammoth.default || mammoth;
  const { value } = await api.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return { text: value };
}

export async function parseDocument(file) {
  const name = file.name || "document";
  const ext = name.split(".").pop().toLowerCase();
  if (file.size > 15 * 1024 * 1024) throw new Error("That file is over 15 MB. Try a smaller one.");

  let out;
  if (ext === "pdf" || file.type === "application/pdf") out = await readPdf(file);
  else if (ext === "docx") out = await readDocx(file);
  else if (["txt", "md", "markdown"].includes(ext) || file.type.startsWith("text/")) out = { text: await file.text() };
  else throw new Error("Only PDF, DOCX, TXT and MD files are supported.");

  const full = clean(out.text || "");
  if (full.length < 20) {
    throw new Error(
      ext === "pdf"
        ? "I couldn't find any text in that PDF. It may be a scan (an image), which isn't supported yet."
        : "I couldn't find any text in that file."
    );
  }
  const truncated = full.length > MAX_DOC_CHARS || (out.pagesRead && out.pagesRead < out.pages);
  const text = full.slice(0, MAX_DOC_CHARS);
  return {
    name,
    text,
    chars: text.length,
    truncated,
    pages: out.pages || null,
    pagesRead: out.pagesRead || null,
  };
}
