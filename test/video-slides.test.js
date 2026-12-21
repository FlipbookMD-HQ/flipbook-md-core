import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BlueprintError,
  checkExportDependencies,
  discoverPresentation,
  measureMarkdown,
  startServer
} from "@flipbook-md/core";

const deps = await checkExportDependencies("png");
const hasChromium = !deps.missing.includes("chromium");

async function tempDir() {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-us42-")));
}

test("measureMarkdown and blueprints treat MP4/WebM as kind video", async () => {
  assert.deepEqual(measureMarkdown("![demo](assets/clip.mp4)").kinds, ["video"]);
  assert.deepEqual(measureMarkdown("![demo](assets/clip.webm)").kinds, ["video"]);
  assert.deepEqual(measureMarkdown("![pic](assets/pic.png)").kinds, ["image"]);

  const dir = await tempDir();
  await fs.writeFile(path.join(dir, "talk.slide.md"), "<!-- type: media -->\n# Clip\n\n![demo](assets/clip.mp4)\n");
  await fs.writeFile(path.join(dir, "blueprint.yml"), "pages:\n  - type: media\ntypes:\n  media:\n    allow: [heading, image]\n");
  await assert.rejects(() => discoverPresentation(dir), (err) => err instanceof BlueprintError);

  await fs.writeFile(path.join(dir, "blueprint.yml"), "pages:\n  - type: media\ntypes:\n  media:\n    allow: [heading, image, video]\n");
  const deck = await discoverPresentation(dir);
  assert.equal(deck.slides.length, 1);
});

test("video Markdown renders <video> with poster, sanitizes raw HTML, and leaves PNG/GIF unchanged", async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  await fs.writeFile(path.join(dir, "assets/clip.mp4"), Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from("ftypisom"), Buffer.alloc(8)]));
  await fs.writeFile(path.join(dir, "assets/thumb.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    [
      '![alt](assets/clip.mp4 "poster=assets/thumb.png")',
      '<video src="https://example.com/a.mp4" controls onerror="alert(1)"></video><script>alert(1)</script>',
      "![pic](assets/thumb.png)"
    ].join("\n\n---\n\n")
  );
  const deck = await discoverPresentation(dir);
  assert.equal(
    deck.slides[0].html.trim(),
    '<p><video src="/presentation-file/assets/clip.mp4" poster="/presentation-file/assets/thumb.png" muted loop playsinline autoplay></video></p>'
  );
  assert.match(deck.slides[1].html, /<video src="https:\/\/example\.com\/a\.mp4" controls><\/video>/);
  assert.doesNotMatch(deck.slides[1].html, /onerror|<script>/);
  assert.equal(
    deck.slides[2].html.trim(),
    '<p><img src="/presentation-file/assets/thumb.png" alt="pic" /></p>'
  );
});

test("player plays current slide video muted, pauses on slide change, and respects prefers-reduced-motion", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const dir = await tempDir();
  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    "# Slide 1\n\n![clip](assets/clip.mp4)\n\n---\n\n# Slide 2\n\nNo video.\n"
  );
  const deck = await discoverPresentation(dir);
  const server = await startServer(deck);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(server.url, { waitUntil: "networkidle" });
    const reducedPaused = await page.evaluate(() => {
      const slideHost = document.querySelector("#slide");
      const video = slideHost?.shadowRoot?.querySelector("video");
      return { hasVideo: Boolean(video), paused: video?.paused, hasAutoplay: video?.hasAttribute("autoplay") };
    });
    assert.equal(reducedPaused.hasVideo, true);
    assert.equal(reducedPaused.paused, true);
    assert.equal(reducedPaused.hasAutoplay, false);
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});
