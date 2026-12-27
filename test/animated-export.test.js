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
  assert.equal(res.audio, false);
});

test("exportVideo with audio: true muxes clip audio across slides and mixes multiple clips on the same slide", { skip: !(hasChromium && hasFfmpeg) && "Chromium or ffmpeg not installed" }, async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  const clipA = path.join(dir, "assets/a.mp4");
  const clipB = path.join(dir, "assets/b.mp4");
  await execFileAsync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "color=c=red:s=160x120:d=1.5:r=10",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", clipA
  ]);
  await execFileAsync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "color=c=green:s=160x120:d=1.5:r=10",
    "-f", "lavfi", "-i", "sine=frequency=880:duration=1.5",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", clipB
  ]);

  await fs.writeFile(
    path.join(dir, "talk.slide.md"),
    "# Two Clips\n\n![a](assets/a.mp4)\n\n![b](assets/b.mp4)\n\n---\n\n# Silent Slide\n\nNo clip here.\n"
  );
  const deck = await discoverPresentation(path.join(dir, "talk.slide.md"));

  const outConcat = path.join(dir, "out/concat.mp4");
  const resConcat = await exportVideo(deck, { preset: "x", duration: 3, fps: 10, audio: true, outputDir: outConcat });
  assert.equal(resConcat.audio, true);
  const { stdout: probeConcatJson } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_streams", "-show_format", "-of", "json", outConcat
  ]);
  const probeConcat = JSON.parse(probeConcatJson);
  const audioConcat = probeConcat.streams.find((s) => s.codec_type === "audio");
  assert.ok(audioConcat, "Expected audio stream when audio: true");
  assert.equal(audioConcat.codec_name, "aac");
  assert.ok(Number(probeConcat.format.duration) >= 2.8, `Expected >= 2.8s duration, got ${probeConcat.format.duration}`);

  const outFade = path.join(dir, "out/fade.mp4");
  const resFade = await exportVideo(deck, { preset: "x", duration: 3, fps: 10, transition: "fade", transitionDuration: 0.3, audio: true, outputDir: outFade });
  assert.equal(resFade.audio, true);
  const { stdout: probeFadeJson } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_streams", "-show_format", "-of", "json", outFade
  ]);
  const probeFade = JSON.parse(probeFadeJson);
  const audioFade = probeFade.streams.find((s) => s.codec_type === "audio");
  assert.ok(audioFade, "Expected audio stream with fade transition when audio: true");
  assert.equal(audioFade.codec_name, "aac");
});

test("exportVideo masks overlay corners using computed border-radius and leaves PNG-only decks silent", { skip: !(hasChromium && hasFfmpeg) && "Chromium or ffmpeg not installed" }, async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  const redClip = path.join(dir, "assets/red.mp4");
  await execFileAsync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "color=c=red:s=240x180:d=1:r=10",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", redClip
  ]);
  await fs.writeFile(path.join(dir, "presentation.css"), ".content video { border-radius: 40px; }\n");
  await fs.writeFile(path.join(dir, "talk.slide.md"), "# Rounded\n\n![red](assets/red.mp4)\n");

  const deck = await discoverPresentation(path.join(dir, "talk.slide.md"));
  const outFile = path.join(dir, "out/rounded.mp4");
  const res = await exportVideo(deck, { preset: "x", duration: 1, fps: 10, outputDir: outFile });
  assert.equal(res.layout.length, 1);
  assert.equal(res.layout[0].borderRadius, 40);

  const { x, y, width, height } = res.layout[0];
  const { stdout: rawRgb } = await execFileAsync("ffmpeg", [
    "-v", "error", "-i", outFile, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"
  ], { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 });

  const pixelAt = (px, py) => {
    const off = (py * 1080 + px) * 3;
    return [rawRgb[off], rawRgb[off + 1], rawRgb[off + 2]];
  };
  const [cr, cg, cb] = pixelAt(x + 1, y + 1);
  const [mr, mg, mb] = pixelAt(x + Math.floor(width / 2), y + Math.floor(height / 2));
  assert.ok(mr > 180 && mg < 80 && mb < 80, `Expected red center pixel, got rgb(${mr},${mg},${mb})`);
  assert.ok(cr < 80 && cb < 80, `Expected dark slide background at masked corner, got rgb(${cr},${cg},${cb})`);

  // PNG-only deck with audio: true remains unchanged (no audio stream)
  await fs.writeFile(path.join(dir, "assets/a.png"), PNG_1X1);
  await fs.writeFile(path.join(dir, "static.slide.md"), "# Static\n\n![a](assets/a.png)\n");
  const staticDeck = await discoverPresentation(path.join(dir, "static.slide.md"));
  const staticOut = path.join(dir, "out/static.mp4");
  await exportVideo(staticDeck, { preset: "x", duration: 1, fps: 10, audio: true, outputDir: staticOut });
  const { stdout: staticProbeJson } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_streams", "-of", "json", staticOut
  ]);
  const staticProbe = JSON.parse(staticProbeJson);
  assert.equal(staticProbe.streams.some((s) => s.codec_type === "audio"), false);
});

test("exportVideo keeps a clip's shape: whole in its own slot, cropped in a full-bleed one", { skip: !(hasChromium && hasFfmpeg) && "Chromium or ffmpeg not installed" }, async () => {
  const dir = await tempDir();
  await fs.mkdir(path.join(dir, "assets"));
  // A red square in the middle of a wide blue clip: it stays square only if the clip is not stretched.
  await execFileAsync("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "color=c=blue:s=640x360:d=1:r=10,drawbox=x=220:y=80:w=200:h=200:color=red:t=fill",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", path.join(dir, "assets/wide.mp4")
  ]);
  await fs.writeFile(path.join(dir, "presentation.css"), '.content[data-layout="quote"] video { width: 600px; height: 600px; max-height: none; object-fit: contain; }\n');
  const clip = "![wide](assets/wide.mp4)\n";
  await fs.writeFile(path.join(dir, "talk.slide.md"), `${clip}\n---\n\n<!-- layout: full-bleed -->\n\n${clip}\n---\n\n<!-- layout: quote -->\n\n${clip}`);
  const deck = await discoverPresentation(path.join(dir, "talk.slide.md"));
  const outFile = path.join(dir, "out/shape.mp4");
  const { layout } = await exportVideo(deck, { preset: "x", duration: 3, fps: 10, outputDir: outFile });

  assert.deepEqual(layout.map((item) => item.objectFit), ["contain", "cover", "contain"]);
  assert.equal(layout[0].width, 640, "Without a layout the slot has the clip's own size, not 300×150");
  assert.equal(layout[0].height, 360);

  for (const [index, slot] of layout.entries()) {
    const { stdout: rgb } = await execFileAsync("ffmpeg", [
      "-v", "error", "-ss", String(index + 0.5), "-i", outFile, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"
    ], { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 });
    const at = (px, py) => [...rgb.subarray((py * 1080 + px) * 3, (py * 1080 + px) * 3 + 3)];
    const isRed = ([r, , b]) => r > 150 && b < 100;
    const midX = slot.x + Math.floor(slot.width / 2);
    const midY = slot.y + Math.floor(slot.height / 2);
    let across = 0;
    let down = 0;
    for (let i = 0; i < 1080; i += 1) {
      if (isRed(at(i, midY))) across += 1;
      if (isRed(at(midX, i))) down += 1;
    }
    assert.ok(across > 100, `Slide ${index + 1}: the clip is visible`);
    assert.ok(Math.abs(across - down) <= 4, `Slide ${index + 1}: the square is ${across}×${down}`);
    const [, , corner] = at(slot.x + 4, slot.y + 4);
    assert.equal(corner > 180, index !== 2, `Slide ${index + 1}: only the contained clip leaves the slide visible around it`);
  }
});
