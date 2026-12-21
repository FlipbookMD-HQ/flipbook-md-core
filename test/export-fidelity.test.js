import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkExportDependencies, exportCarousel } from "@flipbook-md/core";

const here = path.dirname(fileURLToPath(import.meta.url));
const deps = await checkExportDependencies("png");
const hasChromium = !deps.missing.includes("chromium");

async function tempDir() {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-fidelity-")));
}

test("launchChromium reports installCommand when PLAYWRIGHT_BROWSERS_PATH has no binary", async () => {
  const empty = await tempDir();
  const out = await tempDir();
  const script = `
    import { exportCarousel } from "@flipbook-md/core";
    const deck = {
      title: "T",
      theme: "midnight",
      themeCss: "",
      root: ${JSON.stringify(out)},
      slides: [{ index: 0, title: "One", template: "flow", html: "<h1>Hi</h1>" }]
    };
    try {
      await exportCarousel(deck, { outputDir: ${JSON.stringify(out)} });
      console.error("expected rejection");
      process.exit(1);
    } catch (err) {
      console.log(err.message);
    }
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], {
    cwd: path.resolve(here, ".."),
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: empty }
  });
  assert.match(stdout, /npx playwright install chromium/);
  assert.doesNotMatch(stdout, /browserType\.launch/);
});

test("clipped names overflowing elements with selector, text, and overflowPx, and omits slides that fit", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const out = await tempDir();
  const deck = {
    title: "Overflow",
    theme: "midnight",
    themeCss: "",
    root: out,
    slides: [
      { index: 0, title: "Fits", template: "flow", html: "<h1>Short</h1><p>Fits nicely.</p>" },
      { index: 1, title: "Too tall", template: "flow", html: "<h1 style=\"font-size:320px;line-height:1.2\">Giant Heading That Overflows</h1><p style=\"margin-top:900px\">Pushed down</p>" }
    ]
  };
  const result = await exportCarousel(deck, { preset: "linkedin-landscape", outputDir: out });
  assert.equal(result.clipped.length, 1);
  assert.equal(result.clipped[0].slide, 2);
  assert.ok(result.clipped[0].elements.length >= 1);
  const first = result.clipped[0].elements[0];
  assert.equal(typeof first.selector, "string");
  assert.ok(first.selector.length > 0);
  assert.ok(first.text.length > 0);
  assert.ok(first.overflowPx > 1);
});

test("decorative ::after pseudo-elements do not trigger clipped, while real overflowing text still does", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const out = await tempDir();
  const themeCss = ".slide-body::after { content: ''; display: block; height: 40px; margin-top: 800px; background: red; }";
  const deck = {
    title: "Pseudo",
    theme: "midnight",
    themeCss,
    root: out,
    slides: [
      { index: 0, title: "Fits with pseudo", template: "flow", html: "<h1>Fits</h1><p>Short paragraph.</p>" },
      { index: 1, title: "Real overflow", template: "flow", html: "<h1>Overflow</h1>" + "<p>Line of text</p>".repeat(25) }
    ]
  };
  const result = await exportCarousel(deck, { preset: "x", outputDir: out });
  assert.deepEqual(result.clipped.map((c) => c.slide), [2]);
});

import { renderExportDocument } from "@flipbook-md/core";
import { PRESETS } from "../src/export.js";

test("eyebrow renders for chrome decks (including header: null) and is hidden on poster layout", async () => {
  const deck = {
    title: "Eyebrow Deck",
    theme: "midnight",
    themeCss: "",
    root: os.tmpdir(),
    chrome: {
      counter: { corner: "bottom-right", line: "solid", lineAlign: "middle", lineLength: "64px", ornament: null },
      header: null,
      footer: null
    },
    templates: {
      poster_tpl: { name: "poster_tpl", column: 1, row: 1, width: 1, height: 1, align: "center", role: "cover", layout: "poster", density: null, area: { column: "1", row: "1" } }
    },
    slides: [
      { index: 0, title: "Regular", template: "flow", html: "<h1>Regular</h1>" },
      { index: 1, title: "Poster", template: "poster_tpl", layout: "poster", html: "<h1>Poster</h1>" }
    ]
  };
  const regularDoc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.ok(regularDoc.includes(String.raw`\u003cp class=\"eyebrow\"\u003eEyebrow Deck\u003c/p\u003e`));
  const posterDoc = await renderExportDocument(deck, deck.slides[1], 1, PRESETS.instagram);
  assert.ok(posterDoc.includes(String.raw`[data-layout=\"poster\"] .eyebrow{display:none}`));
});

test("export embeds Inter @font-face as data URL and inlines theme .woff2 fonts", async () => {
  const dir = await tempDir();
  const fakeFont = Buffer.from("wOF2testfontdata");
  await fs.writeFile(path.join(dir, "custom.woff2"), fakeFont);
  const deck = {
    title: "Fonts",
    theme: "midnight",
    themeCss: '@font-face { font-family: "Custom"; src: url("custom.woff2") format("woff2"); }',
    root: dir,
    slides: [{ index: 0, title: "One", template: "flow", html: "<h1>Hi</h1>" }]
  };
  const doc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.match(doc, /@font-face\{[^}]*src:url\("data:font\/woff2;base64,/);
  assert.match(doc, new RegExp(`data:font/woff2;base64,${fakeFont.toString("base64")}`));
  assert.ok(doc.length < 100_000, `Expected compact export doc, got ${doc.length} bytes`);
});

test("image max-height scales with preset height while preserving data-layout caps", async () => {
  const deck = {
    title: "Images",
    theme: "midnight",
    themeCss: "",
    root: os.tmpdir(),
    chrome: {
      counter: { corner: "bottom-right", line: "solid", lineAlign: "middle", lineLength: "64px", ornament: null },
      header: null,
      footer: null
    },
    templates: {
      media_tpl: { name: "media_tpl", column: 1, row: 1, width: 1, height: 1, align: "start", role: "media", layout: "media", density: null, area: { column: "1", row: "1" } }
    },
    slides: [{ index: 0, title: "Img", template: "flow", html: "<img src='x.png'>" }]
  };
  const tiktok = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.tiktok);
  const match = tiktok.match(/\.content img,\.content video\{max-width:100%;max-height:(\d+)px/);
  assert.ok(match);
  assert.ok(Number(match[1]) > 432, `Expected TikTok image cap > 432px, got ${match[1]}px`);
  assert.ok(tiktok.includes(String.raw`.content[data-layout=\"media\"] .slide-body img,.content[data-layout=\"media\"] .slide-body video{height:408px`));
});

test("pre code reset survives unlayered theme code rules in export and slide.css", async () => {
  const deck = {
    title: "Code",
    theme: "midnight",
    themeCss: "code { border: 1px solid red; background: yellow; }",
    root: os.tmpdir(),
    slides: [{ index: 0, title: "Code", template: "flow", html: "<p>Inline <code>x</code></p><pre><code>block</code></pre>" }]
  };
  const doc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.match(doc, /\.content pre code\{padding:0;border:0;border-radius:0;background:transparent;font-size:1em\}/);
  const slideCss = await fs.readFile(path.resolve(here, "../public/slide.css"), "utf8");
  assert.match(slideCss, /\npre code \{ padding: 0; border: 0; border-radius: 0; background: transparent; \}/);

  if (hasChromium) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(doc, { waitUntil: "load" });
      const styles = await page.evaluate(() => {
        const sr = document.getElementById("canvas").shadowRoot;
        const inlineStyle = getComputedStyle(sr.querySelector("p code"));
        const blockStyle = getComputedStyle(sr.querySelector("pre code"));
        return {
          inlineBorder: inlineStyle.borderTopWidth,
          blockBorder: blockStyle.borderTopWidth,
          blockBg: blockStyle.backgroundColor
        };
      });
      assert.equal(styles.inlineBorder, "1px");
      assert.equal(styles.blockBorder, "0px");
      assert.equal(styles.blockBg, "rgba(0, 0, 0, 0)");
    } finally {
      await browser.close();
    }
  }
});

test("content uses overflow-wrap: normal while code, pre, and links use anywhere, preserving text-wrap: pretty", async () => {
  const deck = {
    title: "Wrap",
    theme: "midnight",
    themeCss: ".content p { text-wrap: pretty; }",
    root: os.tmpdir(),
    slides: [{ index: 0, title: "Wrap", template: "flow", html: "<p>Hello <a href='https://example.com'>link</a> <code>tok</code></p><pre><code>x</code></pre>" }]
  };
  const doc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.match(doc, /\.content\{[^}]*overflow-wrap:normal/);
  assert.match(doc, /\.content a\{[^}]*overflow-wrap:anywhere/);
  assert.match(doc, /\.content code\{[^}]*overflow-wrap:anywhere/);
  assert.match(doc, /\.content pre\{[^}]*overflow-wrap:anywhere/);

  if (hasChromium) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(doc, { waitUntil: "load" });
      const computed = await page.evaluate(() => {
        const sr = document.getElementById("canvas").shadowRoot;
        return {
          pWrap: getComputedStyle(sr.querySelector("p")).overflowWrap,
          pTextWrap: getComputedStyle(sr.querySelector("p")).textWrap,
          aWrap: getComputedStyle(sr.querySelector("a")).overflowWrap,
          codeWrap: getComputedStyle(sr.querySelector("code")).overflowWrap,
          preWrap: getComputedStyle(sr.querySelector("pre")).overflowWrap
        };
      });
      assert.equal(computed.pWrap, "normal");
      assert.equal(computed.pTextWrap, "pretty");
      assert.equal(computed.aWrap, "anywhere");
      assert.equal(computed.codeWrap, "anywhere");
      assert.equal(computed.preWrap, "anywhere");
    } finally {
      await browser.close();
    }
  }
});
