import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { checkExportDependencies, discoverPresentation, exportCarousel, exportVideo } from "@flipbook-md/core";

const execFileAsync = promisify(execFile);
const deps = await checkExportDependencies("video");
const hasChromium = !deps.missing.includes("chromium");
const hasFfmpeg = !deps.missing.includes("ffmpeg");

async function tempDir() {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "flipbook-us43-")));
}

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test("layout.json records empty list without media and rectangles for one or two images", { skip: !hasChromium && "Chromium not installed" }, async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  await fs.writeFile(path.join(dir, "assets/a.png"), PNG_1X1);
  await fs.writeFile(path.join(dir, "assets/b.png"), PNG_1X1);

  await fs.writeFile(path.join(dir, "empty.slide.md"), "# No Media\n\nJust text.\n");
  const emptyDeck = await discoverPresentation(path.join(dir, "empty.slide.md"));
  const emptyOut = path.join(dir, "out-empty");
  const emptyRes = await exportCarousel(emptyDeck, { outputDir: emptyOut });
  assert.deepEqual(emptyRes.layout, []);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(emptyOut, "layout.json"), "utf8")), []);

  await fs.writeFile(
    path.join(dir, "media.slide.md"),
    "# Two Images\n\n![first](assets/a.png)\n\n![second](assets/b.png)\n"
  );
  const mediaDeck = await discoverPresentation(path.join(dir, "media.slide.md"));
  const mediaOut = path.join(dir, "out-media");
  const mediaRes = await exportCarousel(mediaDeck, { preset: "x", outputDir: mediaOut });
  assert.equal(mediaRes.layout.length, 2);
  assert.equal(mediaRes.layout[0].slide, 1);
  assert.equal(mediaRes.layout[0].alt, "first");
  assert.equal(mediaRes.layout[0].src, "assets/a.png");
  assert.ok(mediaRes.layout[0].width > 0 && mediaRes.layout[0].height > 0);
  assert.equal(mediaRes.layout[1].alt, "second");
  assert.ok(mediaRes.layout[1].y > mediaRes.layout[0].y);
});

test("exportVideo animates MP4 clips at measured slot, respects clip duration, and supports fade transitions", { skip: !(hasChromium && hasFfmpeg) && "Chromium or ffmpeg not installed" }, async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  const clipPath = path.join(dir, "assets/clip.mp4");
  await execFileAsync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=160x120:rate=10",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", clipPath
  ]);

  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    "# Animated\n\n![clip](assets/clip.mp4)\n\n---\n\n# Static\n\nDone.\n"
  );
  const deck = await discoverPresentation(path.join(dir, "talk.slide.md"));
  const outFile = path.join(dir, "out/video.mp4");
  const res = await exportVideo(deck, {
    preset: "x",
    duration: 2,
    fps: 10,
    transition: "fade",
    transitionDuration: 0.3,
    outputDir: outFile
  });

  assert.ok(res.duration >= 3, `Expected duration >= 3s for 3s clip, got ${res.duration}`);
  assert.ok(res.files.includes("layout.json"));
  assert.equal(res.layout.length, 1);

  const { stdout: probeJson } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_streams", "-show_format", "-of", "json", outFile
  ]);
  const probe = JSON.parse(probeJson);
  const videoStream = probe.streams.find((s) => s.codec_type === "video");
  assert.equal(videoStream.codec_name, "h264");
  assert.equal(videoStream.pix_fmt, "yuv420p");
  assert.equal(videoStream.width, 1080);
  assert.equal(videoStream.height, 1080);
  assert.equal(probe.streams.some((s) => s.codec_type === "audio"), false);

  const frameA = path.join(dir, "frameA.png");
  const frameB = path.join(dir, "frameB.png");
  await execFileAsync("ffmpeg", ["-y", "-ss", "0.2", "-i", outFile, "-frames:v", "1", frameA]);
  await execFileAsync("ffmpeg", ["-y", "-ss", "2.0", "-i", outFile, "-frames:v", "1", frameB]);
  const bytesA = await fs.readFile(frameA);
  const bytesB = await fs.readFile(frameB);
  assert.notEqual(Buffer.compare(bytesA, bytesB), 0, "Expected animated video frames to differ over time");
});
