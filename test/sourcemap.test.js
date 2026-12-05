import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractSlideSourceMap,
  discoverPresentation,
  renderSlideDocument,
  renderExportDocument,
  PRESETS,
  ValidationError
} from "@flipbook-md/core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("extractSlideSourceMap maps headings, paragraphs, list items, blockquotes, and fenced code blocks", () => {
  const md = [
    "# Main **Title**", // 1
    "", // 2
    "Intro paragraph with *emphasis*.", // 3
    "", // 4
    "- First item", // 5
    "- Second item", // 6
    "  continued on next line", // 7
    "", // 8
    "> **Tip:** Remember this", // 9
    "> second quote line", // 10
    "", // 11
    "```js", // 12
    "<!-- inside code -->", // 13
    "const x = 1;", // 14
    "```" // 15
  ].join("\n");

  const entries = extractSlideSourceMap(md);
  assert.deepEqual(entries, [
    { line: 1, endLine: 1, kind: "heading", text: "Main Title" },
    { line: 3, endLine: 3, kind: "paragraph", text: "Intro paragraph with emphasis." },
    { line: 5, endLine: 5, kind: "list_item", text: "First item" },
    { line: 6, endLine: 7, kind: "list_item", text: "Second item\ncontinued on next line" },
    { line: 9, endLine: 10, kind: "blockquote", text: "Tip: Remember this\nsecond quote line" },
    { line: 12, endLine: 15, kind: "code", text: "<!-- inside code -->\nconst x = 1;" }
  ]);
});

test("extractSlideSourceMap accounts for frontmatter, BOM, CRLF, and HTML comment directives", () => {
  const md = [
    "\uFEFF---", // 1
    "title: Cover Slide", // 2
    "template: cover", // 3
    "---", // 4
    "<!-- type: cover -->", // 5
    "# Slide Heading", // 6
    "", // 7
    "<!-- notes:", // 8
    "speaker note line 1", // 9
    "---", // 10
    "speaker note line 2", // 11
    "-->", // 12
    "Body paragraph" // 13
  ].join("\r\n");

  const entries = extractSlideSourceMap(md);
  assert.deepEqual(entries, [
    { line: 6, endLine: 6, kind: "heading", text: "Slide Heading" },
    { line: 13, endLine: 13, kind: "paragraph", text: "Body paragraph" }
  ]);
});

test("extractSlideSourceMap handles loose and nested lists as top-level list_item blocks", () => {
  const md = [
    "1. Parent one", // 1
    "   - Nested a", // 2
    "   - Nested b", // 3
    "", // 4
    "2. Parent two", // 5
    "", // 6
    "After list" // 7
  ].join("\n");

  const entries = extractSlideSourceMap(md);
  assert.deepEqual(entries, [
    { line: 1, endLine: 3, kind: "list_item", text: "Parent one\nNested a\nNested b" },
    { line: 5, endLine: 5, kind: "list_item", text: "Parent two" },
    { line: 7, endLine: 7, kind: "paragraph", text: "After list" }
  ]);
});

test("extractSlideSourceMap computes accurate line offsets for multi-slide single-file decks", () => {
  const deckMd = [
    "---", // 1
    "title: Single File Deck", // 2
    "theme: midnight", // 3
    "---", // 4
    "", // 5
    "# Slide One", // 6
    "", // 7
    "<!-- notes:", // 8
    "Note with --- inside", // 9
    "-->", // 10
    "First slide body", // 11
    "", // 12
    "---", // 13
    "<!-- type: content -->", // 14
    "## Slide Two", // 15
    "", // 16
    "- Bullet A", // 17
    "- Bullet B", // 18
    "", // 19
    "---", // 20
    "", // 21
    "```ts", // 22
    "export const ok = true;", // 23
    "```" // 24
  ].join("\n");

  assert.deepEqual(extractSlideSourceMap(deckMd, { slideIndex: 0 }), [
    { line: 6, endLine: 6, kind: "heading", text: "Slide One" },
    { line: 11, endLine: 11, kind: "paragraph", text: "First slide body" }
  ]);

  assert.deepEqual(extractSlideSourceMap(deckMd, { slideIndex: 1 }), [
    { line: 15, endLine: 15, kind: "heading", text: "Slide Two" },
    { line: 17, endLine: 17, kind: "list_item", text: "Bullet A" },
    { line: 18, endLine: 18, kind: "list_item", text: "Bullet B" }
  ]);

  assert.deepEqual(extractSlideSourceMap(deckMd, { slideIndex: 2 }), [
    { line: 22, endLine: 24, kind: "code", text: "export const ok = true;" }
  ]);

  assert.deepEqual(extractSlideSourceMap(deckMd, { slideIndex: 3 }), []);
});

test("extractSlideSourceMap supports lineOffset and validates inputs", () => {
  assert.deepEqual(extractSlideSourceMap(""), []);
  assert.deepEqual(extractSlideSourceMap(null), []);
  assert.deepEqual(extractSlideSourceMap("# Hello\n\nWorld", { lineOffset: 10 }), [
    { line: 11, endLine: 11, kind: "heading", text: "Hello" },
    { line: 13, endLine: 13, kind: "paragraph", text: "World" }
  ]);

  assert.throws(() => extractSlideSourceMap("# Hi", { lineOffset: -1 }), ValidationError);
  assert.throws(() => extractSlideSourceMap("# Hi", { slideIndex: -1 }), ValidationError);
});

test("renderSlideDocument and renderExportDocument emit zero source-map attributes", async () => {
  const presentation = await discoverPresentation(path.join(root, "examples", "blueprint-talk"));
  for (let index = 0; index < presentation.slides.length; index++) {
    const previewHtml = await renderSlideDocument(presentation, index);
    const exportHtml = await renderExportDocument(presentation, presentation.slides[index], index, PRESETS.instagram);
    for (const html of [previewHtml, exportHtml]) {
      assert.equal(html.includes("data-line"), false);
      assert.equal(html.includes("data-end-line"), false);
      assert.equal(html.includes("sourceMap"), false);
    }
  }
});
