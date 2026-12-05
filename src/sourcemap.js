import { marked } from "marked";
import { ValidationError } from "./writer.js";

const FRONTMATTER = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/;
const NOTES_COMMENT = /<!--\s*notes:[\s\S]*?-->/gi;

function countNewlines(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

function normalizeText(markdown) {
  if (markdown == null) return "";
  const str = String(markdown);
  const withoutBom = str.startsWith("\uFEFF") ? str.slice(1) : str;
  return withoutBom.replace(/\r\n/g, "\n");
}

function singleFileSlideSpans(text) {
  const fm = FRONTMATTER.exec(text);
  const start = fm ? fm[0].length : 0;
  const notes = [...text.matchAll(NOTES_COMMENT)].map((match) => [match.index, match.index + match[0].length]);
  const inNotes = (offset) => notes.some(([from, to]) => offset > from && offset < to);
  const spans = [];
  let chunkStart = start;
  let position = start;
  while (position < text.length) {
    const newline = text.indexOf("\n", position);
    const lineEnd = newline === -1 ? text.length : newline;
    const next = newline === -1 ? text.length : newline + 1;
    if (text.slice(position, lineEnd).trim() === "---" && !inNotes(position)) {
      spans.push([chunkStart, position]);
      chunkStart = next;
    }
    position = next;
  }
  spans.push([chunkStart, text.length]);
  return spans.filter(([from, to]) => text.slice(from, to).trim());
}

function extractInlineText(tokens) {
  let out = "";
  for (const token of tokens ?? []) {
    if (token.type === "image") {
      out += token.text ?? "";
    } else if (token.tokens?.length) {
      out += extractInlineText(token.tokens);
    } else {
      out += token.text ?? "";
    }
  }
  return out;
}

function extractBlockText(tokens, fallback = "") {
  const parts = [];
  for (const token of tokens ?? []) {
    if (token.type === "space" || token.type === "hr" || token.type === "html") continue;
    if (token.type === "heading" || token.type === "paragraph") {
      parts.push(extractInlineText(token.tokens));
    } else if (token.type === "text") {
      parts.push(token.tokens?.length ? extractInlineText(token.tokens) : (token.text ?? ""));
    } else if (token.type === "list") {
      for (const item of token.items ?? []) {
        parts.push(extractBlockText(item.tokens, item.text));
      }
    } else if (token.type === "blockquote") {
      parts.push(extractBlockText(token.tokens, token.text));
    } else if (token.type === "code") {
      parts.push(token.text ?? "");
    }
  }
  const joined = parts.map((part) => part.trim()).filter(Boolean).join("\n").trim();
  return joined || String(fallback ?? "").trim();
}

function lineSpan(raw, startLine) {
  const withoutLeading = raw.replace(/^\n+/, "");
  const leading = countNewlines(raw) - countNewlines(withoutLeading);
  const trimmed = withoutLeading.replace(/\n+$/, "");
  const line = startLine + leading;
  const endLine = line + countNewlines(trimmed);
  return { line, endLine };
}

/**
 * Extracts 1-based `{ line, endLine, kind, text }` source-map entries for top-level
 * headings, paragraphs, list items, blockquotes, and fenced code blocks in a slide.
 * Accounts for YAML frontmatter, HTML comment directives/notes, and optional
 * `lineOffset` or `slideIndex` (for multi-slide single-file decks).
 */
export function extractSlideSourceMap(markdown, options = {}) {
  const lineOffset = options?.lineOffset ?? 0;
  if (!Number.isInteger(lineOffset) || lineOffset < 0) {
    throw new ValidationError("lineOffset must be a non-negative integer.", { field: "lineOffset" });
  }

  const normalized = normalizeText(markdown);
  if (!normalized) return [];

  let body;
  let baseLine;
  if (options?.slideIndex != null) {
    if (!Number.isInteger(options.slideIndex) || options.slideIndex < 0) {
      throw new ValidationError("slideIndex must be a non-negative integer.", { field: "slideIndex" });
    }
    const spans = singleFileSlideSpans(normalized);
    const span = spans[options.slideIndex];
    if (!span) return [];
    body = normalized.slice(span[0], span[1]);
    baseLine = 1 + lineOffset + countNewlines(normalized.slice(0, span[0]));
  } else {
    const fm = FRONTMATTER.exec(normalized);
    const fmLines = fm ? countNewlines(fm[0]) : 0;
    body = fm ? normalized.slice(fm[0].length) : normalized;
    baseLine = 1 + lineOffset + fmLines;
  }

  const tokens = marked.lexer(body, { gfm: true, breaks: false });
  const entries = [];
  let currentLine = baseLine;

  for (const token of tokens) {
    const raw = token.raw ?? "";
    if (token.type === "heading") {
      const { line, endLine } = lineSpan(raw, currentLine);
      const text = (extractInlineText(token.tokens) || token.text || "").trim();
      entries.push({ line, endLine, kind: "heading", text });
    } else if (token.type === "paragraph") {
      const { line, endLine } = lineSpan(raw, currentLine);
      const text = (extractInlineText(token.tokens) || token.text || "").trim();
      entries.push({ line, endLine, kind: "paragraph", text });
    } else if (token.type === "list") {
      let itemLine = currentLine;
      for (const item of token.items ?? []) {
        const itemRaw = item.raw ?? "";
        const { line, endLine } = lineSpan(itemRaw, itemLine);
        const text = extractBlockText(item.tokens, item.text);
        entries.push({ line, endLine, kind: "list_item", text });
        itemLine += countNewlines(itemRaw);
      }
    } else if (token.type === "blockquote") {
      const { line, endLine } = lineSpan(raw, currentLine);
      const text = extractBlockText(token.tokens, token.text);
      entries.push({ line, endLine, kind: "blockquote", text });
    } else if (token.type === "code") {
      const { line, endLine } = lineSpan(raw, currentLine);
      const text = String(token.text ?? "").trim();
      entries.push({ line, endLine, kind: "code", text });
    }
    currentLine += countNewlines(raw);
  }

  return entries;
}
