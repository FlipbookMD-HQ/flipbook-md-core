import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  checkExportDependencies,
  discoverPresentation,
  exportCarousel,
  fileSlug,
  loadConfiguration,
  resolveExportOptions,
  validateNamePattern
} from "@flipbook-md/core";

const deps = await checkExportDependencies("png");
const hasChromium = !deps.missing.includes("chromium");

async function tempDir() {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-us46-")));
}

test("fileSlug strips HTML tags and decodes entities while keeping plain titles unchanged", () => {
  assert.equal(fileSlug("<em>(re)</em>criar."), "re-criar");
  assert.equal(fileSlug("<strong>Bold</strong> &amp; Clear"), "bold-clear");
  assert.equal(fileSlug("*Me segue, É @uminocelo*"), "me-segue-e-uminocelo");
  assert.equal(fileSlug("Plain Title"), "plain-title");
});

test("validateNamePattern accepts {index}, {slug}, {title} and rejects invalid patterns", () => {
  assert.equal(validateNamePattern("{index}-{slug}"), "{index}-{slug}");
  assert.equal(validateNamePattern("{index}"), "{index}");
  assert.equal(validateNamePattern("slide-{index}-{title}"), "slide-{index}-{title}");
  assert.throws(() => validateNamePattern(""), /Invalid namePattern/);
  assert.throws(() => validateNamePattern("{unknown}"), /unknown placeholder/);
  assert.throws(() => validateNamePattern("../{index}"), /path separators/);
  assert.throws(() => validateNamePattern("{index"), /unclosed/);
});

test("loadConfiguration and resolveExportOptions read export.name_pattern", async () => {
  const dir = await tempDir();
  await fs.writeFile(path.join(dir, "configuration.yml"), "export:\n  name_pattern: \"{index}\"\n");
  const config = await loadConfiguration(dir);
  const resolved = resolveExportOptions(config);
  assert.equal(resolved.namePattern, "{index}");

  const overridden = resolveExportOptions(config, { namePattern: "{index}-{slug}" });
  assert.equal(overridden.namePattern, "{index}-{slug}");
});

test("exportCarousel strips HTML in default slug and keeps stable names with namePattern {index}", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const dir = await tempDir();
  const slideFile = path.join(dir, "talk.slide.md");
  await fs.writeFile(slideFile, "# <em>(re)</em>criar.\n\nOne.\n\n---\n\n# <strong>Second</strong>\n\nTwo.\n");
  const deck = await discoverPresentation(slideFile);

  const defaultOut = path.join(dir, "default");
  const defRes = await exportCarousel(deck, { outputDir: defaultOut });
  assert.deepEqual(defRes.files, ["01-re-criar.png", "02-second.png", "layout.json", "README.txt"]);

  const indexOut = path.join(dir, "indexed");
  const idxRes1 = await exportCarousel(deck, { outputDir: indexOut, namePattern: "{index}" });
  assert.deepEqual(idxRes1.files, ["01.png", "02.png", "layout.json", "README.txt"]);

  await fs.writeFile(slideFile, "# Renamed First\n\nOne.\n\n---\n\n# Renamed Second\n\nTwo.\n");
  const renamedDeck = await discoverPresentation(slideFile);
  const idxRes2 = await exportCarousel(renamedDeck, { outputDir: indexOut, namePattern: "{index}" });
  assert.deepEqual(idxRes2.files, ["01.png", "02.png", "layout.json", "README.txt"]);
});
