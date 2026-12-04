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
  const article = shadow.querySelector(".slide-root");
  article.setAttribute("data-template", slide.template || "flow");
  setData(article, "layout", slide.layout);
  setData(article, "role", slide.role);
  setData(article, "density", slide.density);
  const header = presentation.chromeHtml?.header ?? "";
  const footer = presentation.chromeHtml?.footer ?? "";
  article.innerHTML = `${header}<p class="eyebrow">${escapeHtml(presentation.title)}</p><div class="slide-body">${slide.html}</div>${footer}${slide.counterHtml ?? ""}`;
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

channel?.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || message.tab === tabId) return;
  if (message.type === "hello") {
    if (leader) publish("play");
    return;
  }
  applyRemote(message);
});

// The tab that runs the timer tells the others to stop when it closes or reloads,
// so they do not keep showing Pause with nothing advancing.
window.addEventListener("pagehide", () => {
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
  if (overviewOpen || hudHovered || hudHasFocus()) return;
  hud.classList.add("is-hidden");
}

function showHud() {
  if (!hud) return;
  hud.classList.remove("is-hidden");
  if (hudHideTimer) {
    clearTimeout(hudHideTimer);
    hudHideTimer = null;
  }
  if (!overviewOpen && !hudHovered && !hudHasFocus()) {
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
});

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
  }
});

boot();
