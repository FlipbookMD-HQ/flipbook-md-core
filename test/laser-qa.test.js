import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { discoverPresentation, loadSingleFile } from "../src/presentation.js";
import { renderExportDocument } from "../src/export.js";
import { startServer } from "../src/server.js";

async function fixture(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-md-laser-qa-"));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

const deckMarkdown = `---
title: Live Talk
---
# Slide One

Opening remarks.

<!-- notes: Welcome everyone. -->

---

# Slide Two

Deep dive.
`;

test("Export document (#canvas / #slide) contains zero laser or Q&A DOM markers", async () => fixture(async (dir) => {
  const file = path.join(dir, "talk.slide.md");
  await fs.writeFile(file, deckMarkdown);
  const deck = await loadSingleFile(file);
  const doc = await renderExportDocument(deck, deck.slides[0], 0, { width: 1080, height: 1080 });
  assert.doesNotMatch(doc, /laser-dot/);
  assert.doesNotMatch(doc, /laser-toggle/);
  assert.doesNotMatch(doc, /qa-drawer/);
  assert.doesNotMatch(doc, /qa-spotlight/);
  assert.doesNotMatch(doc, /qa-panel/);
}));

test("HTML endpoints serve laser and Q&A controls outside #slide", async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), deckMarkdown);
  const deck = await discoverPresentation(dir);
  const instance = await startServer(deck);
  try {
    const audienceHtml = await fetch(`${instance.url}/`).then((r) => r.text());
    assert.match(audienceHtml, /id="laser-dot"/);
    assert.match(audienceHtml, /id="qa-toggle"/);
    assert.match(audienceHtml, /id="qa-drawer"[^>]*hidden/);
    assert.match(audienceHtml, /id="qa-spotlight"[^>]*hidden/);

    const announcerHtml = await fetch(`${instance.url}/announcer`).then((r) => r.text());
    assert.match(announcerHtml, /id="laser-toggle"/);
    assert.match(announcerHtml, /id="tab-notes"/);
    assert.match(announcerHtml, /id="tab-qa"/);
    assert.match(announcerHtml, /id="qa-panel"[^>]*hidden/);
    assert.match(announcerHtml, /id="qa-list"/);
  } finally {
    await instance.close();
  }
}));

test("Synced laser pointer (L toggle) and live Q&A (Submit, Highlight, Answer, Dismiss) over BroadcastChannel", { timeout: 60_000 }, async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), deckMarkdown);
  const deck = await discoverPresentation(dir);
  const browser = await chromium.launch({ headless: true });
  const instance = await startServer(deck);
  try {
    const context = await browser.newContext();
    const audience = await context.newPage();
    const announcer = await context.newPage();

    await audience.goto(instance.url);
    await announcer.goto(`${instance.url}/announcer`);
    await audience.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 2");
    await announcer.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 2");

    // Toggle laser with L in /announcer
    await announcer.keyboard.press("l");
    await announcer.waitForFunction(() => document.querySelector("#laser-toggle")?.getAttribute("aria-pressed") === "true");

    const announcerBox = await announcer.locator("#slide").boundingBox();
    assert.ok(announcerBox && announcerBox.width > 0 && announcerBox.height > 0);

    // Move pointer to (25%, 50%) of announcer #slide
    await announcer.mouse.move(
      announcerBox.x + announcerBox.width * 0.25,
      announcerBox.y + announcerBox.height * 0.5
    );

    await audience.waitForFunction(() => {
      const dot = document.querySelector("#laser-dot");
      return dot && dot.hidden === false;
    });

    // Verify normalized position on audience #slide and that #slide DOM/shadowRoot is untouched
    const laserCheck = await audience.evaluate(() => {
      const slide = document.querySelector("#slide");
      const dot = document.querySelector("#laser-dot");
      const rect = slide.getBoundingClientRect();
      const dotLeft = parseFloat(dot.style.left);
      const dotTop = parseFloat(dot.style.top);
      const normX = (dotLeft - rect.left) / rect.width;
      const normY = (dotTop - rect.top) / rect.height;
      return {
        normX,
        normY,
        insideSlide: slide.contains(dot) || Boolean(slide.shadowRoot?.contains(dot))
      };
    });
    assert.equal(laserCheck.insideSlide, false);
    assert.ok(Math.abs(laserCheck.normX - 0.25) < 0.05, `Expected normX ~0.25, got ${laserCheck.normX}`);
    assert.ok(Math.abs(laserCheck.normY - 0.5) < 0.05, `Expected normY ~0.5, got ${laserCheck.normY}`);

    // Toggle laser off with L -> dot disappears on /
    await announcer.keyboard.press("l");
    await announcer.waitForFunction(() => document.querySelector("#laser-toggle")?.getAttribute("aria-pressed") === "false");
    await audience.waitForFunction(() => document.querySelector("#laser-dot")?.hidden === true);

    // Audience opens Q&A drawer with Q and submits a question
    await audience.keyboard.press("q");
    await audience.waitForFunction(() => document.querySelector("#qa-drawer")?.hidden === false);
    await audience.fill("#qa-author", "Ada");
    await audience.fill("#qa-input", "How does export stay clean?");
    await audience.click("#qa-submit");
    await audience.waitForFunction(() => document.querySelector("#qa-status")?.textContent === "Question sent!");
    await audience.keyboard.press("Escape");
    await audience.waitForFunction(() => document.querySelector("#qa-drawer")?.hidden === true);

    // Presenter sees badge, opens Q&A tab, highlights question
    await announcer.waitForFunction(() => document.querySelector("#qa-badge")?.textContent === "1");
    await announcer.click("#tab-qa");
    await announcer.waitForFunction(() => document.querySelectorAll(".qa-item").length === 1);
    await announcer.click('.qa-item [data-action="highlight"]');

    await audience.waitForFunction(() => document.querySelector("#qa-spotlight")?.hidden === false);
    assert.equal(await audience.locator("#qa-spotlight-text").textContent(), "How does export stay clean?");
    assert.match(await audience.locator("#qa-spotlight-author").textContent(), /Ada/);

    // Presenter marks answered -> spotlight clears
    await announcer.click('.qa-item [data-action="answer"]');
    await audience.waitForFunction(() => document.querySelector("#qa-spotlight")?.hidden === true);

    // Presenter dismisses -> removed from queue
    await announcer.click('.qa-item [data-action="dismiss"]');
    await announcer.waitForFunction(() => document.querySelectorAll(".qa-item").length === 0);

    // #slide and shadowRoot remain completely free of laser/Q&A elements
    const cleanSlide = await audience.evaluate(() => {
      const slide = document.querySelector("#slide");
      return !slide.querySelector("#laser-dot, #qa-drawer, #qa-spotlight")
        && !slide.shadowRoot?.querySelector("#laser-dot, #qa-drawer, #qa-spotlight");
    });
    assert.equal(cleanSlide, true);
  } finally {
    await browser.close();
    await instance.close();
  }
}));

test("Optional /api/present-events SSE/POST and /api/qa relay sync across separate browser contexts", { timeout: 60_000 }, async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), deckMarkdown);
  const deck = await discoverPresentation(dir);
  const coreInstance = await startServer(deck);
  const qaStore = [];
  const sseClients = new Set();

  const relayServer = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/api/present-events" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive"
      });
      res.write(": connected\n\n");
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }
    if (url.pathname === "/api/present-events" && req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const payload = Buffer.concat(chunks).toString("utf8");
      for (const client of sseClients) client.write(`data: ${payload}\n\n`);
      res.writeHead(204);
      res.end();
      return;
    }
    if (url.pathname === "/api/qa" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ items: qaStore }));
      return;
    }
    if (url.pathname === "/api/qa" && req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { action, item } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const idx = qaStore.findIndex((entry) => entry.id === item.id);
      if (idx >= 0) qaStore[idx] = item;
      else qaStore.unshift(item);
      const eventPayload = JSON.stringify({ tab: "relay", type: action, item });
      for (const client of sseClients) client.write(`data: ${eventPayload}\n\n`);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const upstream = await fetch(`${coreInstance.url}${url.pathname}${url.search}`);
    const body = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, { "Content-Type": upstream.headers.get("content-type") || "application/octet-stream" });
    res.end(body);
  });

  await new Promise((resolve) => relayServer.listen(0, "127.0.0.1", resolve));
  const relayPort = relayServer.address().port;
  const relayUrl = `http://127.0.0.1:${relayPort}`;

  const browser = await chromium.launch({ headless: true });
  try {
    // Separate browser contexts have isolated BroadcastChannels, so sync must go via SSE/POST
    const audienceCtx = await browser.newContext();
    const announcerCtx = await browser.newContext();
    const audience = await audienceCtx.newPage();
    const announcer = await announcerCtx.newPage();

    await audience.goto(relayUrl);
    await announcer.goto(`${relayUrl}/announcer`);
    await audience.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 2");
    await announcer.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 2");

    // Laser event via POST /api/present-events -> EventSource
    await announcer.keyboard.press("l");
    const box = await announcer.locator("#slide").boundingBox();
    await announcer.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4);
    await audience.waitForFunction(() => document.querySelector("#laser-dot")?.hidden === false);

    // Q&A submission via POST /api/qa -> EventSource
    await audience.click("#qa-toggle");
    await audience.fill("#qa-input", "Remote SSE question?");
    await audience.click("#qa-submit");
    await announcer.waitForFunction(() => document.querySelector("#qa-badge")?.textContent === "1");
  } finally {
    for (const client of sseClients) client.end();
    await browser.close();
    await new Promise((resolve) => relayServer.close(resolve));
    await coreInstance.close();
  }
}));
