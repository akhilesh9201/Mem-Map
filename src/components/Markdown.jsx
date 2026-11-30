// Small, dependency-free Markdown renderer. It builds React elements (never raw HTML),
// so model output can't inject markup. Handles headings, bold/italic, inline + fenced code,
// lists, tables, quotes, rules and links.
import { Fragment } from "react";

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_|~~[^~\n]+?~~|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

function renderInline(text, keyPrefix = "i") {
  const segs = String(text).split(/<br\s*\/?>/gi);
  if (segs.length > 1) {
    return segs.flatMap((seg, si) => [si > 0 ? <br key={`${keyPrefix}-br${si}`} /> : null, ...renderInline(seg, `${keyPrefix}-s${si}`)]);
  }
  const parts = String(text).split(INLINE);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (!part) return null;
    if (i % 2 === 0) return <Fragment key={key}>{part}</Fragment>;
    if (part.startsWith("`")) return <code key={key}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") || part.startsWith("__")) return <strong key={key}>{renderInline(part.slice(2, -2), key)}</strong>;
    if (part.startsWith("~~")) return <del key={key}>{renderInline(part.slice(2, -2), key)}</del>;
    if (part.startsWith("*") || part.startsWith("_")) return <em key={key}>{renderInline(part.slice(1, -1), key)}</em>;
    const m = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (m) return <a key={key} href={m[2]} target="_blank" rel="noopener noreferrer">{m[1]}</a>;
    return <Fragment key={key}>{part}</Fragment>;
  });
}

// Lines of a paragraph / cell: keep single line breaks
function renderLines(lines, keyPrefix) {
  return lines.map((line, i) => (
    <Fragment key={`${keyPrefix}-${i}`}>
      {i > 0 && <br />}
      {renderInline(line, `${keyPrefix}-${i}`)}
    </Fragment>
  ));
}

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isBlockStart(line, next) {
  return (
    FENCE.test(line) || HEADING.test(line) || HR.test(line) || LIST.test(line) || QUOTE.test(line) ||
    (line.includes("|") && next !== undefined && TABLE_SEP.test(next))
  );
}

export default function Markdown({ text }) {
  let source = String(text ?? "").replace(/\r\n/g, "\n");
  // While a reply is still streaming, hide an unfinished "**" so raw asterisks never flash
  if ((source.match(/\*\*/g) || []).length % 2 === 1) {
    const at = source.lastIndexOf("**");
    source = source.slice(0, at) + source.slice(at + 2);
  }
  const lines = source.split("\n");
  const out = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    if (FENCE.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) { buf.push(lines[i]); i++; }
      i++; // closing fence (or end while streaming)
      out.push(<pre key={k++} className="md-pre"><code>{buf.join("\n")}</code></pre>);
      continue;
    }

    const h = line.match(HEADING);
    if (h) {
      const level = Math.min(h[1].length, 4);
      const Tag = `h${level}`;
      out.push(<Tag key={k++} className="md-h">{renderInline(h[2], `h${k}`)}</Tag>);
      i++;
      continue;
    }

    if (HR.test(line)) { out.push(<hr key={k++} className="md-hr" />); i++; continue; }

    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) { rows.push(splitRow(lines[i])); i++; }
      out.push(
        <div key={k++} className="md-table-wrap">
          <table className="md-table">
            <thead><tr>{head.map((c, ci) => <th key={ci}>{renderInline(c, `th${ci}`)}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{head.map((_, ci) => <td key={ci}>{renderInline(r[ci] ?? "", `td${ri}-${ci}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (QUOTE.test(line)) {
      const buf = [];
      while (i < lines.length && QUOTE.test(lines[i])) { buf.push(lines[i].match(QUOTE)[1]); i++; }
      out.push(<blockquote key={k++} className="md-quote">{renderLines(buf, `q${k}`)}</blockquote>);
      continue;
    }

    if (LIST.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST);
        if (m) {
          items.push({ depth: m[1].replace(/\t/g, "  ").length, ordered: /\d/.test(m[2]), text: m[3] });
          i++;
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
          items[items.length - 1].text += " " + lines[i].trim(); // wrapped continuation
          i++;
        } else break;
      }
      const renderItems = (from, depth, keyBase) => {
        const Tag = items[from].ordered ? "ol" : "ul";
        const lis = [];
        let idx = from;
        while (idx < items.length && items[idx].depth >= depth) {
          const it = items[idx];
          idx++;
          let nested = null;
          if (idx < items.length && items[idx].depth > it.depth) {
            const res = renderItems(idx, items[idx].depth, `${keyBase}-${idx}`);
            nested = res.node;
            idx = res.next;
          }
          lis.push(<li key={`${keyBase}-li${idx}`}>{renderInline(it.text, `${keyBase}-t${idx}`)}{nested}</li>);
        }
        return { node: <Tag key={keyBase} className="md-list">{lis}</Tag>, next: idx };
      };
      let at = 0;
      while (at < items.length) {
        const res = renderItems(at, items[at].depth, `l${k++}`);
        out.push(res.node);
        at = res.next;
      }
      continue;
    }

    // paragraph: run of plain lines
    const buf = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i], lines[i + 1]))) {
      buf.push(lines[i]);
      i++;
    }
    out.push(<p key={k++} className="md-p">{renderLines(buf, `p${k}`)}</p>);
  }

  return <div className="md">{out}</div>;
}
