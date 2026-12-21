import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  PRESETS,
  addSavedTemplate,
  checkExportDependencies,
  discoverPresentation,
  exportCarousel,
  renderExportDocument,
  renderSlideDocument,
  startServer
} from "@flipbook-md/core";
import { surfaceCss } from "../src/chrome.js";

const deps = await checkExportDependencies("png");
const hasChromium = !deps.missing.includes("chromium");

async function tempDir() {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-us47-")));
}

test("class comment exposes class and data-class without templates.yml while unknown template still fails", async () => {
  const dir = await tempDir();
  await fs.writeFile(path.join(dir, "presentation.css"), ".i-main h1 { color: rgb(255, 0, 0); }\n");
  await fs.writeFile(path.join(dir, "talk.slide.md"), "<!-- class: i-main -->\n# Styled Slide\n\nBody.\n");
  const deck = await discoverPresentation(dir);
  assert.equal(deck.slides[0].className, "i-main");

  const doc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.ok(doc.includes(String.raw`class=\"content i-main\"`));
  assert.ok(doc.includes(String.raw`data-class=\"i-main\"`));

  const slideDoc = await renderSlideDocument(deck, 0);
  assert.ok(slideDoc.includes('class="content i-main"'));
  assert.ok(slideDoc.includes('data-class="i-main"'));

  const server = await startServer(deck);
  try {
    const json = await (await fetch(`${server.url}/api/presentation`)).json();
    assert.equal(json.slides[0].className, "i-main");
    const appJs = await (await fetch(`${server.url}/app.js`)).text();
    assert.match(appJs, /slide\.className/);
  } finally {
    await server.close();
  }

  if (hasChromium) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(doc, { waitUntil: "load" });
      const color = await page.evaluate(() => getComputedStyle(document.getElementById("canvas").shadowRoot.querySelector("h1")).color);
      assert.equal(color, "rgb(255, 0, 0)");
    } finally {
      await browser.close();
    }
  }

  await fs.writeFile(path.join(dir, "bad.slide.md"), "<!-- template: banner -->\n# Bad\n");
  await assert.rejects(() => discoverPresentation(path.join(dir, "bad.slide.md")), /unknown template "banner"/i);
});

test("layout comment sets data-layout and injects layout CSS without a group", async () => {
  const dir = await tempDir();
  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    "<!-- layout: media -->\n# Media\n\n![pic](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)\n\n---\n\n# Plain\n\nNo layout.\n"
  );
  const deck = await discoverPresentation(dir);
  assert.equal(deck.slides[0].layout, "media");
  assert.equal(deck.slides[1].layout, null);

  const playerCss = surfaceCss(deck, ".slide-root");
  assert.match(playerCss, /\.slide-root\[data-layout="media"\]/);

  const mediaDoc = await renderExportDocument(deck, deck.slides[0], 0, PRESETS.instagram);
  assert.ok(mediaDoc.includes(String.raw`data-layout=\"media\"`));
  const plainDoc = await renderExportDocument(deck, deck.slides[1], 1, PRESETS.instagram);
  assert.match(plainDoc, /\\u003cmain class=\\"content\\" data-template=\\"flow\\"\\u003e/);
});

test("full-bleed, two-column, and topics layouts emit CSS and stack predictably on portrait", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const dir = await tempDir();
  const img = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#4a5a80"/></svg>').toString("base64");
  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    [
      `<!-- layout: full-bleed -->\n# Full Bleed\n\n![bg](${img})`,
      `<!-- layout: two-column -->\n# Two Col\n\nShort text.\n\n![side](${img})`,
      `<!-- layout: two-column -->\n# Overflow Col\n\n${"<p>Long text line</p>".repeat(30)}\n\n![side](${img})`,
      `<!-- layout: topics -->\n# Topics\n\n- One\n- Two\n- Three`
    ].join("\n\n---\n\n")
  );
  const deck = await discoverPresentation(dir);
  const css = surfaceCss(deck, ".slide-root");
  assert.match(css, /\[data-layout="full-bleed"\]/);
  assert.match(css, /\[data-layout="two-column"\]/);
  assert.match(css, /\[data-layout="topics"\] \.slide-body ul/);

  const outPortrait = path.join(dir, "out-tiktok");
  const portraitResult = await exportCarousel(deck, { preset: "tiktok", outputDir: outPortrait });
  assert.ok(portraitResult.clipped.some((c) => c.slide === 3), "long text in two-column should report clipped on portrait");

  const outLandscape = path.join(dir, "out-landscape");
  const landscapeResult = await exportCarousel(deck, { preset: "linkedin-landscape", outputDir: outLandscape });
  assert.equal(landscapeResult.count, 4);
});

test("addSavedTemplate reports deckFile: null outside a deck and writes templates.yml for an explicit deck path", async () => {
  const prevHome = process.env.FLIPBOOK_HOME;
  const home = await tempDir();
  process.env.FLIPBOOK_HOME = home;
  try {
    const emptyDir = await tempDir();
    const res1 = await addSavedTemplate({ name: "hero", column: 1, row: 1, width: 2, height: 2, align: "center" }, emptyDir);
    assert.equal(res1.deckFile, null);
    assert.ok(res1.libraryFile.endsWith("hero.yml"));

    const deckDir = await tempDir();
    const slideFile = path.join(deckDir, "talk.slide.md");
    await fs.writeFile(slideFile, "<!-- template: hero -->\n# Hero\n");
    const res2 = await addSavedTemplate({ name: "hero", column: 1, row: 1, width: 2, height: 2, align: "center" }, slideFile);
    assert.equal(res2.deckFile, path.join(deckDir, "templates.yml"));
    const deck = await discoverPresentation(slideFile);
    assert.equal(deck.slides[0].template, "hero");
  } finally {
    if (prevHome === undefined) delete process.env.FLIPBOOK_HOME;
    else process.env.FLIPBOOK_HOME = prevHome;
  }
});
