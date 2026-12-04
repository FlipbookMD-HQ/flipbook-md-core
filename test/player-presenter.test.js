import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { discoverPresentation, loadSingleFile } from "../src/presentation.js";
import { renderExportDocument } from "../src/export.js";
import { startServer } from "../src/server.js";

async function fixture(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-md-"));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

const multiSlideDeck = `---
title: Stage Talk
---
# Slide One

Welcome to the talk.

<!-- notes:
<script>alert("xss")</script>
Opening **speaker** note.
-->

---

# Slide Two

Middle point.

---

# Slide Three

Closing point.

<!-- notes: Final note. -->
`;

const singleSlideDeck = `---
title: Solo Slide
---
# Only One

Just one slide here.
`;

test("Audience Player (/) serves distraction-free cinema stage, HUD pill, and G overview grid", async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), multiSlideDeck);
  const deck = await discoverPresentation(dir);
  const instance = await startServer(deck);
  try {
    const html = await fetch(`${instance.url}/`).then((r) => r.text());
    assert.doesNotMatch(html, /<header class="topbar">/);
    assert.doesNotMatch(html, /<footer>/);
    assert.match(html, /id="slide"/);
    assert.match(html, /class="hud"/);
    assert.match(html, /id="previous"/);
    assert.match(html, /id="counter"/);
    assert.match(html, /id="next"/);
    assert.match(html, /id="play"/);
    assert.match(html, /id="grid-toggle"/);
    assert.match(html, /href="\/announcer"/);
    assert.match(html, /id="fullscreen"/);
    assert.match(html, /id="overview-grid"[^>]*hidden/);
  } finally {
    await instance.close();
  }
}));

test("Presenter View (/announcer) serves Up-next, timer, clock, notes scale, and slide strip", async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), multiSlideDeck);
  const deck = await discoverPresentation(dir);
  const instance = await startServer(deck);
  try {
    const html = await fetch(`${instance.url}/announcer`).then((r) => r.text());
    assert.match(html, /id="slide"/);
    assert.match(html, /id="up-next-slide"/);
    assert.match(html, /id="notes"/);
    assert.match(html, /id="notes-scale-down"/);
    assert.match(html, /id="notes-scale-up"/);
    assert.match(html, /id="speaker-timer"/);
    assert.match(html, /id="timer-toggle"/);
    assert.match(html, /id="timer-reset"/);
    assert.match(html, /id="wall-clock"/);
    assert.match(html, /id="slide-strip"/);
    assert.match(html, /id="previous"/);
    assert.match(html, /id="play"/);
    assert.match(html, /id="counter"/);
    assert.match(html, /id="next"/);

    const payload = await fetch(`${instance.url}/api/presentation`).then((r) => r.json());
    assert.equal(payload.slides.length, 3);
    assert.doesNotMatch(payload.slides[0].notesHtml, /<script/i);
    assert.match(payload.slides[0].notesHtml, /<strong>speaker<\/strong>/);
  } finally {
    await instance.close();
  }
}));

test("Export document (#canvas / #slide) contains zero HUD, overview grid, or announcer chrome", async () => fixture(async (dir) => {
  const file = path.join(dir, "talk.slide.md");
  await fs.writeFile(file, multiSlideDeck);
  const deck = await loadSingleFile(file);
  const doc = await renderExportDocument(deck, deck.slides[0], 0, { width: 1080, height: 1080 });
  assert.doesNotMatch(doc, /class="hud"/);
  assert.doesNotMatch(doc, /overview-grid/);
  assert.doesNotMatch(doc, /up-next-slide/);
  assert.doesNotMatch(doc, /speaker-timer/);
  assert.doesNotMatch(doc, /notes-scale/);
  assert.doesNotMatch(doc, /Opening/);
}));

test("Audience Player HUD, keyboard navigation, G overview grid, Esc priority, and single-slide deck", { timeout: 60_000 }, async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), multiSlideDeck);
  const deck = await discoverPresentation(dir);
  const browser = await chromium.launch({ headless: true });
  const instance = await startServer(deck);
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${instance.url}/?slide=2`);
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "2 / 3");

    // HUD stays visible while keyboard focus is inside nav.hud
    await page.locator("#next").focus();
    const hudFocusedVisible = await page.evaluate(() => !document.querySelector("nav.hud").classList.contains("is-hidden"));
    assert.equal(hudFocusedVisible, true);

    // Keyboard navigation: ArrowLeft, ArrowRight, Space, Home, End, P
    await page.locator("#slide").evaluate((el) => el.focus?.());
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 3");
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "2 / 3");
    await page.keyboard.press("End");
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "3 / 3");
    await page.keyboard.press("Home");
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 3");
    await page.keyboard.press("p");
    await page.waitForFunction(() => document.querySelector("#play")?.getAttribute("aria-pressed") === "true");
    await page.keyboard.press("p");
    await page.waitForFunction(() => document.querySelector("#play")?.getAttribute("aria-pressed") === "false");

    // G opens overview grid, Esc closes grid without leaving page, clicking card jumps
    await page.keyboard.press("g");
    await page.waitForFunction(() => document.querySelector("#overview-grid")?.hidden === false);
    const cardCount = await page.locator(".overview-card").count();
    assert.equal(cardCount, 3);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#overview-grid")?.hidden === true);

    await page.click("#grid-toggle");
    await page.waitForFunction(() => document.querySelector("#overview-grid")?.hidden === false);
    await page.click('.overview-card[data-index="2"]');
    await page.waitForFunction(() => document.querySelector("#overview-grid")?.hidden === true);
    await page.waitForFunction(() => document.querySelector("#counter")?.textContent === "3 / 3");

    // #slide shadowRoot stays clean (no HUD or grid elements inside #slide)
    const cleanSlide = await page.evaluate(() => {
      const host = document.querySelector("#slide");
      return host.shadowRoot !== null && !host.querySelector("nav.hud") && !host.shadowRoot.querySelector("nav.hud");
    });
    assert.equal(cleanSlide, true);
  } finally {
    await browser.close();
    await instance.close();
  }
}));

test("Presenter View Up-next, End of presentation, timer, notes scale, slide strip, and BroadcastChannel sync", { timeout: 60_000 }, async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "talk.slide.md"), multiSlideDeck);
  const deck = await discoverPresentation(dir);
  const browser = await chromium.launch({ headless: true });
  const instance = await startServer(deck);
  try {
    const context = await browser.newContext();
    const audience = await context.newPage();
    const announcer = await context.newPage();
    await audience.goto(instance.url);
    await announcer.goto(`${instance.url}/announcer`);
    await audience.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 3");
    await announcer.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 3");

    // Up next shows Slide Two
    const upNextText = await announcer.evaluate(() => {
      const preview = document.querySelector("#up-next-slide .up-next-preview");
      return preview?.shadowRoot?.textContent || "";
    });
    assert.match(upNextText, /Slide Two/);

    // Notes scale A+ / A- persisted in localStorage
    await announcer.click("#notes-scale-up");
    assert.equal(await announcer.evaluate(() => localStorage.getItem("flipbook-notes-scale")), "1.15");
    await announcer.click("#notes-scale-down");
    assert.equal(await announcer.evaluate(() => localStorage.getItem("flipbook-notes-scale")), "1");

    // Speaker timer Start / Pause / Reset
    assert.equal(await announcer.locator("#speaker-timer").textContent(), "00:00");
    await announcer.click("#timer-toggle");
    assert.equal(await announcer.locator("#timer-toggle").textContent(), "Pause");
    await announcer.click("#timer-toggle");
    assert.equal(await announcer.locator("#timer-toggle").textContent(), "Start");
    await announcer.click("#timer-reset");
    assert.equal(await announcer.locator("#speaker-timer").textContent(), "00:00");

    // Slide jump strip jumps to last slide and syncs Audience over BroadcastChannel
    await announcer.click('.strip-item[data-index="2"]');
    await audience.waitForFunction(() => document.querySelector("#counter")?.textContent === "3 / 3");
    await announcer.waitForFunction(() => document.querySelector("#up-next-slide")?.textContent?.includes("End of presentation"));
  } finally {
    await browser.close();
    await instance.close();
  }
}));

test("Single-slide deck renders 1 / 1, disables Play, and shows End of presentation in /announcer", { timeout: 60_000 }, async () => fixture(async (dir) => {
  await fs.writeFile(path.join(dir, "solo.slide.md"), singleSlideDeck);
  const deck = await discoverPresentation(dir);
  const browser = await chromium.launch({ headless: true });
  const instance = await startServer(deck);
  try {
    const context = await browser.newContext();
    const announcer = await context.newPage();
    await announcer.goto(`${instance.url}/announcer`);
    await announcer.waitForFunction(() => document.querySelector("#counter")?.textContent === "1 / 1");
    assert.equal(await announcer.locator("#play").isDisabled(), true);
    assert.match(await announcer.locator("#up-next-slide").textContent(), /End of presentation/);
  } finally {
    await browser.close();
    await instance.close();
  }
}));
