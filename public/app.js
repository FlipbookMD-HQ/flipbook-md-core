const slideRoot = document.querySelector("#slide");
const titleRoot = document.querySelector("#deck-title");
const counter = document.querySelector("#counter");
const progress = document.querySelector("#progress-bar");
const previous = document.querySelector("#previous");
const next = document.querySelector("#next");
const playButton = document.querySelector("#play");
const notesRoot = document.querySelector("#notes");
const upNextRoot = document.querySelector("#up-next-slide");
const slideStrip = document.querySelector("#slide-strip");
const hud = document.querySelector("nav.hud");
const gridToggle = document.querySelector("#grid-toggle");
const gridClose = document.querySelector("#grid-close");
const overviewDialog = document.querySelector("#overview-grid");
const overviewCards = document.querySelector("#overview-cards");
const notesScaleDown = document.querySelector("#notes-scale-down");
const notesScaleUp = document.querySelector("#notes-scale-up");
const timerDisplay = document.querySelector("#speaker-timer");
const timerToggle = document.querySelector("#timer-toggle");
const timerReset = document.querySelector("#timer-reset");
const wallClock = document.querySelector("#wall-clock");
const laserToggle = document.querySelector("#laser-toggle");
const laserDot = document.querySelector("#laser-dot");
const tabNotes = document.querySelector("#tab-notes");
const tabQa = document.querySelector("#tab-qa");
const qaBadge = document.querySelector("#qa-badge");
const notesScaleControls = document.querySelector("#notes-scale-controls");
const qaPanel = document.querySelector("#qa-panel");
const qaList = document.querySelector("#qa-list");
const qaEmpty = document.querySelector("#qa-empty");
const qaToggle = document.querySelector("#qa-toggle");
const qaDrawer = document.querySelector("#qa-drawer");
const qaClose = document.querySelector("#qa-close");
const qaForm = document.querySelector("#qa-form");
const qaAuthor = document.querySelector("#qa-author");
const qaInput = document.querySelector("#qa-input");
const qaStatus = document.querySelector("#qa-status");
const qaSpotlight = document.querySelector("#qa-spotlight");
const qaSpotlightText = document.querySelector("#qa-spotlight-text");
const qaSpotlightAuthor = document.querySelector("#qa-spotlight-author");

const tabId = Math.random().toString(36).slice(2);
let channel = null;
try { channel = new BroadcastChannel("flipbook-md"); } catch { channel = null; }

const HUD_IDLE_MS = 2500;
const NOTES_SCALES = ["0.9", "1", "1.15", "1.3", "1.5"];
const PREVIEW_W = 960;
const PREVIEW_H = 540;

let presentation;
let current = 0;
let playing = false;
let leader = false;
let timer = null;
let pendingRemote = null;
let shown = null;

let hudHideTimer = null;
let hudHovered = false;
let overviewOpen = false;
let overviewBuilt = false;

let notesScale = "1";
let speakerElapsedMs = 0;
let speakerRunning = false;
let speakerStartedAt = 0;
let speakerInterval = null;

let laserActive = false;
let lastLaser = null;
let laserRaf = 0;
let laserPending = null;

let qaItems = [];
let qaDrawerOpen = false;
let remoteEventsEnabled = false;
let remoteQaEnabled = false;
let eventsUrl = "/api/present-events";
let qaUrl = "/api/qa";
let eventSource = null;

function mountSlide(host, { live = false } = {}) {
  if (host.shadowRoot) return host.shadowRoot;
  const shadow = host.attachShadow({ mode: "open" });
  const base = document.createElement("link");
  base.rel = "stylesheet";
  base.href = "/slide.css";
  const templates = document.createElement("link");
  templates.rel = "stylesheet";
  templates.href = "/templates.css";
  const theme = document.createElement("link");
  theme.rel = "stylesheet";
  theme.href = "/presentation.css";
  const article = document.createElement("article");
  article.className = "slide-root";
  if (live) article.setAttribute("aria-live", "polite");
  shadow.append(base, templates, theme, article);
  return shadow;
}

function intervalMs() {
  const seconds = Number(presentation?.playback?.interval);
  const safe = Number.isFinite(seconds) && seconds > 0 && seconds <= 600 ? seconds : 5;
  return safe * 1000;
}

function remember() {
  try {
    localStorage.setItem("flipbook-index", String(current));
  } catch {
    // Private mode can reject storage. The deck still plays in this tab.
  }
}

function restoreIndex() {
  try {
    const raw = localStorage.getItem("flipbook-index");
    const saved = Number(raw);
    if (raw != null && Number.isInteger(saved)) current = saved;
  } catch {
    // Ignore storage failures and start at the first slide.
  }
}

function publish(type = "goto") {
  channel?.postMessage({ tab: tabId, type, index: current, playing: Boolean(playing && leader) });
  remember();
}

function clearTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function syncPlayButton() {
  if (!playButton || !presentation?.slides?.length) return;
  const atEnd = current >= presentation.slides.length - 1;
  playButton.disabled = atEnd && !playing;
  playButton.setAttribute("aria-pressed", playing ? "true" : "false");
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  const label = document.createElement("span");
  label.textContent = playing ? "Pause" : "Play";
  playButton.replaceChildren(document.createTextNode(playing ? "❚❚ " : "▶ "), label);
}

function setData(article, name, value) {
  if (value) article.setAttribute(`data-${name}`, value);
  else article.removeAttribute(`data-${name}`);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function renderNotes(slide) {
  if (!notesRoot) return;
  notesRoot.innerHTML = slide.notesHtml || `<p class="notes-empty">No notes for this slide.</p>`;
}

// The new slide animates in. `delta` is how far the deck moved, so a slide enters from the side it came from.
function animateIn(article, delta) {
  const transition = presentation.playback?.transition;
  if (!delta || !transition || transition.type === "none" || !article.animate) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const ms = Math.min(5, Math.max(0, Number(transition.duration) || 0)) * 1000;
  if (!ms) return;
  article.getAnimations().forEach((animation) => animation.cancel());
  const frames = transition.type === "slide"
    ? [{ opacity: 0, transform: `translateX(${delta > 0 ? 8 : -8}%)` }, { opacity: 1, transform: "translateX(0)" }]
    : [{ opacity: 0 }, { opacity: 1 }];
  article.animate(frames, { duration: ms, easing: "ease-out" });
}

function renderSlideInto(host, slide, { live = false, animateDelta = 0 } = {}) {
  const shadow = mountSlide(host, { live });
  shadow.querySelectorAll("video").forEach((video) => {
    video.pause?.();
    video.currentTime = 0;
  });
  const article = shadow.querySelector(".slide-root");
  article.className = slide.className ? `slide-root ${slide.className}` : "slide-root";
  article.setAttribute("data-template", slide.template || "flow");
  setData(article, "class", slide.className);
  setData(article, "layout", slide.layout);
  setData(article, "role", slide.role);
  setData(article, "density", slide.density);
  const header = presentation.chromeHtml?.header ?? "";
  const footer = presentation.chromeHtml?.footer ?? "";
  article.innerHTML = `${header}<p class="eyebrow">${escapeHtml(presentation.title)}</p><div class="slide-body">${slide.html}</div>${footer}${slide.counterHtml ?? ""}`;
  const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  article.querySelectorAll("video").forEach((video) => {
    if (!live || reducedMotion) {
      video.removeAttribute("autoplay");
      video.pause?.();
    } else {
      video.muted = true;
      video.play?.().catch(() => {});
    }
  });
  shadow.querySelectorAll("a").forEach((anchor) => {
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  });
  if (animateDelta) animateIn(article, animateDelta);
}

function fitPreview(container, preview) {
  if (!container || !preview) return;
  const rect = container.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.min(rect.width / PREVIEW_W, rect.height / PREVIEW_H);
  const offsetX = Math.max(0, (rect.width - PREVIEW_W * scale) / 2);
  const offsetY = Math.max(0, (rect.height - PREVIEW_H * scale) / 2);
  preview.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
}

function renderUpNext() {
  if (!upNextRoot || !presentation?.slides?.length) return;
  const nextIndex = current + 1;
  if (nextIndex >= presentation.slides.length) {
    upNextRoot.innerHTML = `<p class="up-next-end">End of presentation</p>`;
    return;
  }
  let preview = upNextRoot.querySelector(".up-next-preview");
  if (!preview) {
    upNextRoot.innerHTML = "";
    preview = document.createElement("div");
    preview.className = "up-next-preview";
    upNextRoot.appendChild(preview);
  }
  renderSlideInto(preview, presentation.slides[nextIndex]);
  fitPreview(upNextRoot.parentElement, preview);
}

function syncSlideStrip() {
  if (!slideStrip) return;
  slideStrip.querySelectorAll(".strip-item").forEach((btn) => {
    const idx = Number(btn.dataset.index);
    const active = idx === current;
    btn.classList.toggle("is-active", active);
    if (active) {
      btn.setAttribute("aria-current", "true");
      btn.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    } else {
      btn.removeAttribute("aria-current");
    }
  });
}

function buildSlideStrip() {
  if (!slideStrip || !presentation?.slides?.length) return;
  const fragment = document.createDocumentFragment();
  presentation.slides.forEach((slide, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "strip-item";
    btn.dataset.index = String(idx);
    const num = document.createElement("span");
    num.className = "strip-item-num";
    num.textContent = String(idx + 1);
    const label = document.createElement("span");
    label.className = "strip-item-title";
    label.textContent = slide.title || `Slide ${idx + 1}`;
    btn.append(num, label);
    btn.addEventListener("click", () => go(idx));
    fragment.appendChild(btn);
  });
  slideStrip.replaceChildren(fragment);
  syncSlideStrip();
}

function render() {
  if (!presentation?.slides?.length) return;
  current = Math.max(0, Math.min(current, presentation.slides.length - 1));
  const slide = presentation.slides[current];
  const delta = shown == null ? 0 : current - shown;
  renderSlideInto(slideRoot, slide, { live: true, animateDelta: delta });
  counter.textContent = `${current + 1} / ${presentation.slides.length}`;
  progress.style.width = `${((current + 1) / presentation.slides.length) * 100}%`;
  previous.disabled = current === 0;
  next.disabled = current === presentation.slides.length - 1;
  shown = current;
  renderNotes(slide);
  renderUpNext();
  syncPlayButton();
  syncSlideStrip();
  syncOverviewActive();
}

function go(index) {
  if (!presentation?.slides?.length) return;
  current = index;
  render();
  if (playing) {
    clearTimer();
    if (current >= presentation.slides.length - 1) {
      playing = false;
      leader = false;
    } else {
      leader = true;
      timer = setInterval(tick, intervalMs());
    }
    syncPlayButton();
  }
  publish("goto");
}

function setPlaying(nextState) {
  if (!presentation?.slides?.length) return;
  clearTimer();
  if (nextState && current < presentation.slides.length - 1) {
    playing = true;
    leader = true;
    timer = setInterval(tick, intervalMs());
  } else {
    playing = false;
    leader = false;
  }
  syncPlayButton();
  publish("play");
}

function tick() {
  if (!leader || !playing) return;
  current += 1;
  render();
  if (current >= presentation.slides.length - 1) {
    clearTimer();
    playing = false;
    leader = false;
    syncPlayButton();
  }
  publish("goto");
}

function applyRemote(message) {
  if (!presentation?.slides?.length) {
    pendingRemote = message;
    return;
  }
  if (!Number.isInteger(message.index)) return;
  clearTimer();
  leader = false;
  current = message.index;
  playing = Boolean(message.playing);
  render();
  remember();
}

function handleIncomingEvent(message) {
  if (!message || message.tab === tabId) return;
  if (message.type === "hello") {
    if (leader) publish("play");
    if (qaItems.length && document.body.classList.contains("announcer")) {
      channel?.postMessage({ tab: tabId, type: "qa-sync", items: qaItems });
    }
    return;
  }
  if (message.type === "laser") {
    applyLaserEvent(message);
    return;
  }
  if (message.type === "qa-submit" || message.type === "qa-update") {
    if (message.item) upsertQaItem(message.item);
    return;
  }
  if (message.type === "qa-sync" && Array.isArray(message.items)) {
    message.items.forEach((item) => upsertQaItem(item));
    return;
  }
  applyRemote(message);
}

channel?.addEventListener("message", (event) => {
  handleIncomingEvent(event.data);
});

// The tab that runs the timer tells the others to stop when it closes or reloads,
// so they do not keep showing Pause with nothing advancing.
window.addEventListener("pagehide", () => {
  if (laserActive) setLaserActive(false);
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  if (!leader || !playing) return;
  clearTimer();
  playing = false;
  leader = false;
  publish("play");
});

/* Auto-hiding floating HUD on / */
function hudHasFocus() {
  return Boolean(hud && document.activeElement && hud.contains(document.activeElement));
}

function hideHud() {
  if (!hud) return;
  if (overviewOpen || qaDrawerOpen || hudHovered || hudHasFocus()) return;
  hud.classList.add("is-hidden");
}

function showHud() {
  if (!hud) return;
  hud.classList.remove("is-hidden");
  if (hudHideTimer) {
    clearTimeout(hudHideTimer);
    hudHideTimer = null;
  }
  if (!overviewOpen && !qaDrawerOpen && !hudHovered && !hudHasFocus()) {
    hudHideTimer = setTimeout(hideHud, HUD_IDLE_MS);
  }
}

if (hud) {
  document.addEventListener("pointermove", showHud, { passive: true });
  document.addEventListener("pointerdown", showHud, { passive: true });
  hud.addEventListener("pointerenter", () => {
    hudHovered = true;
    showHud();
  });
  hud.addEventListener("pointerleave", () => {
    hudHovered = false;
    showHud();
  });
  hud.addEventListener("focusin", showHud);
  hud.addEventListener("focusout", () => {
    setTimeout(showHud, 0);
  });
}

/* G Slide Overview Grid on / */
function syncOverviewActive() {
  if (!overviewCards) return;
  overviewCards.querySelectorAll(".overview-card").forEach((card) => {
    const idx = Number(card.dataset.index);
    const active = idx === current;
    card.classList.toggle("is-active", active);
    if (active) card.setAttribute("aria-current", "true");
    else card.removeAttribute("aria-current");
  });
}

function fitAllOverviewThumbs() {
  if (!overviewCards) return;
  overviewCards.querySelectorAll(".overview-thumb").forEach((thumb) => {
    const inner = thumb.querySelector(".overview-thumb-inner");
    fitPreview(thumb, inner);
  });
}

function buildOverviewGrid() {
  if (overviewBuilt || !overviewCards || !presentation?.slides?.length) return;
  overviewBuilt = true;
  const fragment = document.createDocumentFragment();
  presentation.slides.forEach((slide, idx) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "overview-card";
    card.dataset.index = String(idx);

    const thumb = document.createElement("div");
    thumb.className = "overview-thumb";
    const inner = document.createElement("div");
    inner.className = "overview-thumb-inner";
    renderSlideInto(inner, slide);
    thumb.appendChild(inner);

    const meta = document.createElement("div");
    meta.className = "overview-meta";
    const num = document.createElement("span");
    num.className = "overview-num";
    num.textContent = String(idx + 1);
    const title = document.createElement("span");
    title.className = "overview-title";
    title.textContent = slide.title || `Slide ${idx + 1}`;
    meta.append(num, title);

    card.append(thumb, meta);
    card.addEventListener("click", () => {
      go(idx);
      closeOverview();
    });
    fragment.appendChild(card);
  });
  overviewCards.replaceChildren(fragment);
  syncOverviewActive();
}

function openOverview() {
  if (!overviewDialog || !presentation?.slides?.length) return;
  buildOverviewGrid();
  overviewOpen = true;
  overviewDialog.hidden = false;
  gridToggle?.setAttribute("aria-expanded", "true");
  if (hudHideTimer) {
    clearTimeout(hudHideTimer);
    hudHideTimer = null;
  }
  syncOverviewActive();
  requestAnimationFrame(() => {
    fitAllOverviewThumbs();
    const activeCard = overviewCards?.querySelector(`.overview-card[data-index="${current}"]`);
    activeCard?.focus();
  });
}

function closeOverview() {
  if (!overviewDialog || !overviewOpen) return;
  overviewOpen = false;
  overviewDialog.hidden = true;
  gridToggle?.setAttribute("aria-expanded", "false");
  gridToggle?.focus();
  showHud();
}

function toggleOverview() {
  if (overviewOpen) closeOverview();
  else openOverview();
}

gridToggle?.addEventListener("click", toggleOverview);
gridClose?.addEventListener("click", closeOverview);

/* Notes font scale in /announcer */
function restoreNotesScale() {
  try {
    const saved = localStorage.getItem("flipbook-notes-scale");
    if (saved && NOTES_SCALES.includes(saved)) return saved;
  } catch {
    // Ignore storage failures and default to 1.
  }
  return "1";
}

function applyNotesScale(scale) {
  notesScale = NOTES_SCALES.includes(scale) ? scale : "1";
  if (notesRoot) notesRoot.style.fontSize = `${notesScale}rem`;
  try {
    localStorage.setItem("flipbook-notes-scale", notesScale);
  } catch {
    // Ignore storage failures; scale remains active in memory.
  }
  const idx = NOTES_SCALES.indexOf(notesScale);
  if (notesScaleDown) notesScaleDown.disabled = idx <= 0;
  if (notesScaleUp) notesScaleUp.disabled = idx >= NOTES_SCALES.length - 1;
}

notesScaleDown?.addEventListener("click", () => {
  const idx = NOTES_SCALES.indexOf(notesScale);
  if (idx > 0) applyNotesScale(NOTES_SCALES[idx - 1]);
});

notesScaleUp?.addEventListener("click", () => {
  const idx = NOTES_SCALES.indexOf(notesScale);
  if (idx < NOTES_SCALES.length - 1) applyNotesScale(NOTES_SCALES[idx + 1]);
});

/* Speaker elapsed timer + Wall clock in /announcer */
function formatElapsed(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function currentElapsedMs() {
  return speakerRunning ? speakerElapsedMs + (Date.now() - speakerStartedAt) : speakerElapsedMs;
}

function updateTimerDisplay() {
  if (timerDisplay) timerDisplay.textContent = formatElapsed(currentElapsedMs());
}

function syncTimerButton() {
  if (!timerToggle) return;
  timerToggle.textContent = speakerRunning ? "Pause" : "Start";
  timerToggle.setAttribute("aria-pressed", speakerRunning ? "true" : "false");
}

timerToggle?.addEventListener("click", () => {
  if (speakerRunning) {
    speakerElapsedMs = currentElapsedMs();
    speakerRunning = false;
    if (speakerInterval) {
      clearInterval(speakerInterval);
      speakerInterval = null;
    }
  } else {
    speakerStartedAt = Date.now();
    speakerRunning = true;
    speakerInterval = setInterval(updateTimerDisplay, 250);
  }
  syncTimerButton();
  updateTimerDisplay();
});

timerReset?.addEventListener("click", () => {
  speakerRunning = false;
  speakerElapsedMs = 0;
  if (speakerInterval) {
    clearInterval(speakerInterval);
    speakerInterval = null;
  }
  syncTimerButton();
  updateTimerDisplay();
});

function updateWallClock() {
  if (!wallClock) return;
  try {
    wallClock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    wallClock.textContent = "";
  }
}

if (wallClock) {
  updateWallClock();
  setInterval(updateWallClock, 1000);
}

if (upNextRoot?.parentElement && typeof ResizeObserver !== "undefined") {
  const ro = new ResizeObserver(() => {
    fitPreview(upNextRoot.parentElement, upNextRoot.querySelector(".up-next-preview"));
  });
  ro.observe(upNextRoot.parentElement);
}

window.addEventListener("resize", () => {
  if (overviewOpen) fitAllOverviewThumbs();
  if (lastLaser?.active) positionLaserDot(lastLaser.x, lastLaser.y);
});

/* Synced laser pointer (/announcer -> /) */
function emitPresentEvent(payload) {
  channel?.postMessage(payload);
  if (!remoteEventsEnabled) return;
  fetch(eventsUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).catch(() => {});
}

function positionLaserDot(x, y) {
  if (!laserDot || !slideRoot) return;
  const rect = slideRoot.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const cx = Math.max(0, Math.min(1, x));
  const cy = Math.max(0, Math.min(1, y));
  laserDot.style.left = `${rect.left + cx * rect.width}px`;
  laserDot.style.top = `${rect.top + cy * rect.height}px`;
}

function applyLaserEvent(message) {
  if (!laserDot) return;
  if (!message.active || !Number.isFinite(message.x) || !Number.isFinite(message.y)) {
    lastLaser = null;
    laserDot.hidden = true;
    return;
  }
  lastLaser = { active: true, x: message.x, y: message.y };
  positionLaserDot(message.x, message.y);
  laserDot.hidden = false;
}

function setLaserActive(nextState) {
  laserActive = Boolean(nextState);
  if (laserToggle) laserToggle.setAttribute("aria-pressed", laserActive ? "true" : "false");
  slideRoot?.classList.toggle("is-laser-active", laserActive);
  if (!laserActive) {
    laserPending = null;
    if (laserRaf) {
      cancelAnimationFrame(laserRaf);
      laserRaf = 0;
    }
    emitPresentEvent({ tab: tabId, type: "laser", active: false });
  }
}

function sendLaserPointer(event) {
  if (!laserActive || !slideRoot) return;
  const rect = slideRoot.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  laserPending = { tab: tabId, type: "laser", active: true, x, y };
  if (!laserRaf) {
    laserRaf = requestAnimationFrame(() => {
      laserRaf = 0;
      if (laserPending && laserActive) {
        emitPresentEvent(laserPending);
        laserPending = null;
      }
    });
  }
}

if (laserToggle && slideRoot) {
  laserToggle.addEventListener("click", () => setLaserActive(!laserActive));
  slideRoot.addEventListener("pointermove", sendLaserPointer);
  slideRoot.addEventListener("pointerdown", sendLaserPointer);
  slideRoot.addEventListener("pointerleave", () => {
    if (laserActive) emitPresentEvent({ tab: tabId, type: "laser", active: false });
  });
  slideRoot.addEventListener("pointercancel", () => {
    if (laserActive) emitPresentEvent({ tab: tabId, type: "laser", active: false });
  });
}

/* Live audience Q&A (/ <-> /announcer) */
function setSidebarTab(tab) {
  if (!tabNotes || !tabQa || !notesRoot || !qaPanel) return;
  const isQa = tab === "qa";
  tabNotes.setAttribute("aria-selected", isQa ? "false" : "true");
  tabQa.setAttribute("aria-selected", isQa ? "true" : "false");
  notesRoot.hidden = isQa;
  if (notesScaleControls) notesScaleControls.hidden = isQa;
  qaPanel.hidden = !isQa;
}

tabNotes?.addEventListener("click", () => setSidebarTab("notes"));
tabQa?.addEventListener("click", () => setSidebarTab("qa"));

function renderQaSpotlight() {
  if (!qaSpotlight || !qaSpotlightText || !qaSpotlightAuthor) return;
  const highlighted = qaItems.find((item) => item.status === "highlighted");
  if (!highlighted) {
    qaSpotlight.hidden = true;
    qaSpotlightText.textContent = "";
    qaSpotlightAuthor.textContent = "";
    return;
  }
  qaSpotlightText.textContent = highlighted.text;
  qaSpotlightAuthor.textContent = highlighted.author ? `— ${highlighted.author}` : "";
  qaSpotlight.hidden = false;
}

function renderQaList() {
  if (!qaList || !qaEmpty) return;
  const visible = qaItems.filter((item) => item.status !== "dismissed");
  const openCount = visible.filter((item) => item.status !== "answered").length;
  if (qaBadge) {
    qaBadge.textContent = String(openCount);
    qaBadge.hidden = openCount === 0;
  }
  qaEmpty.hidden = visible.length > 0;
  const fragment = document.createDocumentFragment();
  visible.forEach((item) => {
    const card = document.createElement("article");
    card.className = "qa-item";
    if (item.status === "highlighted") card.classList.add("is-highlighted");
    if (item.status === "answered") card.classList.add("is-answered");
    card.dataset.qaId = item.id;

    const meta = document.createElement("div");
    meta.className = "qa-item-meta";
    const author = document.createElement("span");
    author.className = "qa-item-author";
    author.textContent = item.author || "Audience";
    const status = document.createElement("span");
    status.className = "qa-item-status";
    status.textContent = item.status === "open" ? "" : item.status;
    meta.append(author, status);

    const text = document.createElement("p");
    text.className = "qa-item-text";
    text.textContent = item.text;

    const actions = document.createElement("div");
    actions.className = "qa-item-actions";

    const highlightBtn = document.createElement("button");
    highlightBtn.type = "button";
    highlightBtn.className = "qa-action-btn";
    highlightBtn.dataset.action = "highlight";
    highlightBtn.setAttribute("aria-pressed", item.status === "highlighted" ? "true" : "false");
    highlightBtn.textContent = item.status === "highlighted" ? "Unhighlight" : "Highlight";
    highlightBtn.addEventListener("click", () => updateQaStatus(item.id, item.status === "highlighted" ? "open" : "highlighted"));

    const answerBtn = document.createElement("button");
    answerBtn.type = "button";
    answerBtn.className = "qa-action-btn";
    answerBtn.dataset.action = "answer";
    answerBtn.textContent = "Answer";
    answerBtn.addEventListener("click", () => updateQaStatus(item.id, "answered"));

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "qa-action-btn";
    dismissBtn.dataset.action = "dismiss";
    dismissBtn.textContent = "Dismiss";
    dismissBtn.addEventListener("click", () => updateQaStatus(item.id, "dismissed"));

    actions.append(highlightBtn, answerBtn, dismissBtn);
    card.append(meta, text, actions);
    fragment.appendChild(card);
  });
  qaList.replaceChildren(fragment);
}

function upsertQaItem(incoming) {
  if (!incoming || typeof incoming.id !== "string" || typeof incoming.text !== "string") return;
  if (incoming.status === "highlighted") {
    qaItems.forEach((existing) => {
      if (existing.id !== incoming.id && existing.status === "highlighted") existing.status = "open";
    });
  }
  const idx = qaItems.findIndex((item) => item.id === incoming.id);
  if (idx >= 0) qaItems[idx] = { ...qaItems[idx], ...incoming };
  else qaItems.unshift({ ...incoming });
  renderQaList();
  renderQaSpotlight();
}

function emitQaEvent(type, item) {
  channel?.postMessage({ tab: tabId, type, item });
  if (!remoteQaEnabled) return;
  fetch(qaUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: type, item })
  }).catch(() => {});
}

function updateQaStatus(id, nextStatus) {
  const item = qaItems.find((entry) => entry.id === id);
  if (!item) return;
  if (nextStatus === "highlighted") {
    qaItems.forEach((entry) => {
      if (entry.id !== id && entry.status === "highlighted") entry.status = "open";
    });
  }
  item.status = nextStatus;
  renderQaList();
  renderQaSpotlight();
  emitQaEvent("qa-update", { ...item });
}

function openQaDrawer() {
  if (!qaDrawer) return;
  qaDrawerOpen = true;
  qaDrawer.hidden = false;
  qaToggle?.setAttribute("aria-expanded", "true");
  if (qaStatus) qaStatus.textContent = "";
  if (hudHideTimer) {
    clearTimeout(hudHideTimer);
    hudHideTimer = null;
  }
  qaInput?.focus();
}

function closeQaDrawer() {
  if (!qaDrawer || !qaDrawerOpen) return;
  qaDrawerOpen = false;
  qaDrawer.hidden = true;
  qaToggle?.setAttribute("aria-expanded", "false");
  qaToggle?.focus();
  showHud();
}

function toggleQaDrawer() {
  if (qaDrawerOpen) closeQaDrawer();
  else openQaDrawer();
}

qaToggle?.addEventListener("click", toggleQaDrawer);
qaClose?.addEventListener("click", closeQaDrawer);

qaForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = qaInput?.value.trim() || "";
  if (!text) return;
  const author = qaAuthor?.value.trim() || "Audience";
  const item = {
    id: `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    author,
    text,
    status: "open",
    createdAt: Date.now()
  };
  upsertQaItem(item);
  emitQaEvent("qa-submit", item);
  if (qaInput) qaInput.value = "";
  if (qaStatus) qaStatus.textContent = "Question sent!";
});

function connectRemoteStream() {
  if (!remoteEventsEnabled || typeof EventSource === "undefined" || eventSource) return;
  try {
    eventSource = new EventSource(eventsUrl);
    eventSource.onmessage = (event) => {
      try {
        handleIncomingEvent(JSON.parse(event.data));
      } catch {
        // Ignore malformed SSE payloads.
      }
    };
  } catch {
    eventSource = null;
  }
}

async function initRemoteBridge() {
  if (presentation?.eventsUrl) eventsUrl = presentation.eventsUrl;
  if (presentation?.qaUrl) qaUrl = presentation.qaUrl;
  if (presentation?.capabilities?.events) remoteEventsEnabled = true;
  if (presentation?.capabilities?.qa) remoteQaEnabled = true;
  if (presentation?.capabilities?.remote !== false) {
    try {
      const res = await fetch(qaUrl);
      if (res.ok) {
        remoteQaEnabled = true;
        if (presentation?.capabilities?.events !== false) remoteEventsEnabled = true;
        const data = await res.json();
        if (Array.isArray(data?.items)) {
          data.items.forEach((item) => upsertQaItem(item));
        }
      }
    } catch {
      // Local BroadcastChannel-only mode.
    }
  }
  connectRemoteStream();
}

async function boot() {
  if (notesRoot) applyNotesScale(restoreNotesScale());
  if (timerDisplay) updateTimerDisplay();
  try {
    const response = await fetch("/api/presentation");
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    presentation = await response.json();
    document.title = document.body.classList.contains("announcer")
      ? `${presentation.title} · Presenter · Flipbook MD`
      : `${presentation.title} · Flipbook MD`;
    if (titleRoot) titleRoot.textContent = presentation.title;
    buildSlideStrip();
    // ?slide=N (1-based) or the server's startSlide opens on that slide and tells the announcer.
    const requested = Number(new URLSearchParams(location.search).get("slide") ?? presentation.startSlide ?? NaN);
    if (Number.isInteger(requested) && requested >= 1) {
      pendingRemote = null;
      current = requested - 1;
      render();
      publish("goto");
    } else if (pendingRemote) {
      const message = pendingRemote;
      pendingRemote = null;
      applyRemote(message);
    } else {
      restoreIndex();
      render();
    }
    channel?.postMessage({ tab: tabId, type: "hello" });
    initRemoteBridge();
    showHud();
  } catch (error) {
    slideRoot.innerHTML = `<p class="loading">Could not load this presentation: ${escapeHtml(error.message)}</p>`;
  }
}

previous?.addEventListener("click", () => go(current - 1));
next?.addEventListener("click", () => go(current + 1));
playButton?.addEventListener("click", () => setPlaying(!playing));
document.querySelector("#fullscreen")?.addEventListener("click", toggleFullscreen);

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
}

function moveOverviewFocus(delta) {
  const cards = Array.from(overviewCards?.querySelectorAll(".overview-card") ?? []);
  if (!cards.length) return;
  const activeIdx = cards.indexOf(document.activeElement);
  const base = activeIdx >= 0 ? activeIdx : current;
  const nextIdx = Math.max(0, Math.min(cards.length - 1, base + delta));
  cards[nextIdx]?.focus();
}

document.addEventListener("keydown", (event) => {
  if (qaDrawerOpen && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeQaDrawer();
    return;
  }
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  if (!presentation?.slides?.length) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;

  if (overviewOpen) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeOverview();
    } else if (event.key.toLowerCase() === "g") {
      event.preventDefault();
      closeOverview();
    } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      moveOverviewFocus(1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      moveOverviewFocus(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveOverviewFocus(-presentation.slides.length);
    } else if (event.key === "End") {
      event.preventDefault();
      moveOverviewFocus(presentation.slides.length);
    }
    return;
  }

  if (event.key === "ArrowRight") {
    event.preventDefault();
    go(current + 1);
  } else if (event.key === " ") {
    if (document.activeElement?.closest("button, a")) return;
    event.preventDefault();
    go(current + 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    go(current - 1);
  } else if (event.key === "Home") {
    event.preventDefault();
    go(0);
  } else if (event.key === "End") {
    event.preventDefault();
    go(presentation.slides.length - 1);
  } else if (event.key.toLowerCase() === "p") {
    event.preventDefault();
    setPlaying(!playing);
  } else if (event.key.toLowerCase() === "f") {
    toggleFullscreen();
  } else if (event.key.toLowerCase() === "g" && overviewDialog) {
    event.preventDefault();
    toggleOverview();
  } else if (event.key.toLowerCase() === "l" && laserToggle) {
    event.preventDefault();
    setLaserActive(!laserActive);
  } else if (event.key.toLowerCase() === "q" && qaToggle) {
    event.preventDefault();
    toggleQaDrawer();
  }
});

boot();
