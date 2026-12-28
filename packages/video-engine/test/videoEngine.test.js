import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { buildTemplateElements, defaultContinuity, visualTemplateRegistry } from "@shorts/ai-core";
import { MockTTSProvider } from "@shorts/ai-providers";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import {
  formatAssSubtitles,
  renderCompositionToSvg,
  renderShortVideo,
  verifyRenderedVideo,
} from "../src/index.js";

async function findInstalledBinaries() {
  const candidates = [
    [
      "C:\\Users\\ASUS\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.1-full_build\\bin\\ffmpeg.exe",
      "C:\\Users\\ASUS\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.1-full_build\\bin\\ffprobe.exe",
    ],
    ["ffmpeg", "ffprobe"],
  ];
  for (const [ffmpegBin, ffprobeBin] of candidates) {
    const ok = await new Promise((resolve) => {
      execFile(ffmpegBin, ["-version"], { timeout: 3_000 }, (err) => resolve(!err));
    });
    if (ok) return { ffmpegBin, ffprobeBin };
  }
  return null;
}

test("formatAssSubtitles produces 9:16 ASS script with timed Dialogue events", () => {
  const ass = formatAssSubtitles([
    { startMs: 0, endMs: 1_500, text: "Black holes bend time." },
    { startMs: 1_500, endMs: 3_200, text: "Light cannot escape." },
  ]);
  assert.match(ass, /PlayResX: 1080/u);
  assert.match(ass, /PlayResY: 1920/u);
  assert.match(
    ass,
    /Dialogue: 0,0:00:00\.00,0:00:01\.50,ShortsCaption,,0,0,0,,\{\\an2\\fscx114\\fscy114\\t\(0,95,\\fscx100\\fscy100\)\}BLACK HOLES BEND/u,
  );
});

test("renderCompositionToSvg renders 1080x1920 SVG from visual composition", () => {
  const continuity = defaultContinuity("cinematic");
  const svg = renderCompositionToSvg({
    composition: {
      visualContinuity: continuity,
      background: { type: "gradient", startColor: "#17151B", endColor: "#2b2147", angle: 135 },
      elements: buildTemplateElements(
        "TitleReveal",
        { title: "Solar Storms" },
        continuity.palette,
        4,
        visualTemplateRegistry.get("TitleReveal").defaultAnimation,
      ),
    },
  });
  assert.match(svg, /^<svg[^>]+width="1080" height="1920"/u);
  assert.match(svg, /Solar Storms/u);
});

test("verifyRenderedVideo flags mismatched dimensions, wrong codec, and missing audio", () => {
  const passing = verifyRenderedVideo(
    {
      durationMs: 4_000,
      width: 1080,
      height: 1920,
      frameRate: 30,
      hasVideo: true,
      hasAudio: true,
      videoCodec: "h264",
      audioCodec: "aac",
      fileSizeBytes: 50_000,
    },
    { expectedDurationMs: 4_000 },
  );
  assert.equal(passing.ok, true);

  const failing = verifyRenderedVideo(
    {
      durationMs: 4_000,
      width: 720,
      height: 1280,
      frameRate: 30,
      hasVideo: true,
      hasAudio: false,
      videoCodec: "vp9",
      audioCodec: null,
      fileSizeBytes: 50_000,
    },
    { expectedDurationMs: 4_000 },
  );
  assert.equal(failing.ok, false);
  assert.equal(failing.issues.length, 3);
});

test("renderShortVideo renders and verifies a real 1080x1920 H.264/AAC MP4 with FFmpeg", async (t) => {
  const bins = await findInstalledBinaries();
  if (!bins) {
    t.skip("FFmpeg binary is not available in this environment.");
    return;
  }

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-video-engine-"));
  try {
    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const tts = new MockTTSProvider();
    const continuity = defaultContinuity("modern-dark-technology");
    const wav1 = await tts.synthesize({ text: "Black holes warp space.", targetDurationSec: 1.5 });
    const wav2 = await tts.synthesize({ text: "Time slows down nearby.", targetDurationSec: 1.5 });

    const storedWav1 = await storage.putObject({ key: "p1/s1/audio/1.wav", body: wav1.audioBytes });
    const storedWav2 = await storage.putObject({ key: "p1/s1/audio/2.wav", body: wav2.audioBytes });

    const result = await renderShortVideo({
      script: {
        id: "s1",
        projectId: "p1",
        scenes: [
          { id: "sc1", sceneNumber: 1, duration: 2, narration: "Black holes warp space." },
          { id: "sc2", sceneNumber: 2, duration: 2, narration: "Time slows down nearby." },
        ],
      },
      compositions: [
        {
          scriptSceneId: "sc1",
          status: "READY",
          composition: {
            sceneId: "sc1",
            visualContinuity: continuity,
            background: {
              type: "gradient",
              startColor: "#101522",
              endColor: "#1B2440",
              angle: 135,
            },
            elements: buildTemplateElements(
              "TitleReveal",
              { title: "Black Holes" },
              continuity.palette,
              2,
              visualTemplateRegistry.get("TitleReveal").defaultAnimation,
            ),
          },
        },
        {
          scriptSceneId: "sc2",
          status: "READY",
          composition: {
            sceneId: "sc2",
            visualContinuity: continuity,
            background: { type: "solid", color: "#101522" },
            elements: buildTemplateElements(
              "NumberCounter",
              { value: 100, label: "Gravity Pull", unit: "x" },
              continuity.palette,
              2,
              visualTemplateRegistry.get("NumberCounter").defaultAnimation,
            ),
          },
        },
      ],
      assets: [
        {
          id: "aud-1",
          type: "AUDIO",
          status: "READY",
          scriptSceneId: "sc1",
          storageKey: storedWav1.storageKey,
          metadata: { durationMs: wav1.durationMs },
        },
        {
          id: "aud-2",
          type: "AUDIO",
          status: "READY",
          scriptSceneId: "sc2",
          storageKey: storedWav2.storageKey,
          metadata: { durationMs: wav2.durationMs },
        },
        {
          id: "sub-1",
          type: "SUBTITLE",
          status: "READY",
          storageKey: "p1/s1/sub.vtt",
          metadata: {
            cues: [
              { startMs: 0, endMs: 1_500, text: "Black holes warp space." },
              { startMs: 1_500, endMs: 3_000, text: "Time slows down nearby." },
            ],
          },
        },
      ],
      storage,
      videoId: "vid-1",
      ffmpegBin: bins.ffmpegBin,
      ffprobeBin: bins.ffprobeBin,
      options: { preset: "ultrafast" },
    });

    assert.equal(result.quality.ok, true);
    assert.equal(result.probe.width, 1080);
    assert.equal(result.probe.height, 1920);
    assert.equal(result.probe.videoCodec, "h264");
    assert.equal(result.probe.audioCodec, "aac");
    assert.equal(await storage.exists(result.storageKey), true);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("renderShortVideo renders cinematic VIDEO_CLIP scenes without requiring templates", async (t) => {
  const bins = await findInstalledBinaries();
  if (!bins) {
    t.skip("FFmpeg binary is not available in this environment.");
    return;
  }

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "shorts-video-cinematic-"));
  try {
    const sampleClipPath = path.join(tempRoot, "sample-clip.mp4");
    await new Promise((resolve, reject) => {
      execFile(
        bins.ffmpegBin,
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc2=size=720x1280:rate=30:duration=1.5",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-pix_fmt",
          "yuv420p",
          sampleClipPath,
        ],
        { timeout: 15_000, windowsHide: true },
        (err) => (err ? reject(err) : resolve()),
      );
    });

    const storage = createLocalAssetStorage({ rootDir: tempRoot });
    const tts = new MockTTSProvider();
    const wav1 = await tts.synthesize({ text: "Goa waves at sunrise.", targetDurationSec: 2 });
    const storedWav1 = await storage.putObject({ key: "p1/s2/audio/1.wav", body: wav1.audioBytes });
    const clipBytes = await readFile(sampleClipPath);
    const storedClip = await storage.putObject({ key: "p1/s2/clips/1.mp4", body: clipBytes });

    const result = await renderShortVideo({
      script: {
        id: "s2",
        projectId: "p1",
        scenes: [{ id: "sc1", sceneNumber: 1, duration: 2, narration: "Goa waves at sunrise." }],
      },
      compositions: [],
      assets: [
        {
          id: "clip-1",
          type: "VIDEO_CLIP",
          status: "READY",
          scriptSceneId: "sc1",
          mimeType: "video/mp4",
          storageKey: storedClip.storageKey,
        },
        {
          id: "aud-1",
          type: "AUDIO",
          status: "READY",
          scriptSceneId: "sc1",
          storageKey: storedWav1.storageKey,
          metadata: { durationMs: wav1.durationMs },
        },
        {
          id: "sub-1",
          type: "SUBTITLE",
          status: "READY",
          storageKey: "p1/s2/sub.vtt",
          metadata: {
            cues: [{ startMs: 0, endMs: 2_000, text: "Goa waves at sunrise." }],
          },
        },
      ],
      storage,
      videoId: "vid-cinematic-1",
      ffmpegBin: bins.ffmpegBin,
      ffprobeBin: bins.ffprobeBin,
      options: { renderMode: "cinematic", preset: "ultrafast" },
    });

    assert.equal(result.quality.ok, true);
    assert.equal(result.probe.width, 1080);
    assert.equal(result.probe.height, 1920);
    assert.equal(result.probe.videoCodec, "h264");
    assert.equal(result.probe.audioCodec, "aac");
    assert.equal(await storage.exists(result.storageKey), true);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("cinematic shot order is visible at frame one and cuts without shortening narration", async (t) => {
  const bins = await findInstalledBinaries();
  if (!bins) {
    t.skip("FFmpeg binary is not available in this environment.");
    return;
  }

  const rootDir = await mkdtemp(path.join(os.tmpdir(), "shorts-video-shots-"));
  t.after(() => rm(rootDir, { recursive: true, force: true }));
  const storage = createLocalAssetStorage({ rootDir });
  const ffmpeg = (args) =>
    promisify(execFile)(bins.ffmpegBin, ["-v", "error", "-y", ...args], {
      cwd: rootDir,
      encoding: "buffer",
      timeout: 15_000,
      windowsHide: true,
    });
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "color=red:s=640x360",
    "-frames:v",
    "1",
    "-update",
    "1",
    "-threads",
    "1",
    "opening.png",
  ]);
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=640x360:r=24:d=0.7",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "closing.mp4",
  ]);
  const audio = await new MockTTSProvider().synthesize({
    text: "A continuous line of narration.",
    targetDurationSec: 2.7,
  });
  const audioAsset = await storage.putObject({ key: "narration.wav", body: audio.audioBytes });
  const scene = { id: "scene", sceneNumber: 1, duration: 8, narration: "A line of narration." };
  const shot = (shotIndex, type, storageKey, mimeType) => ({
    type,
    status: "READY",
    scriptSceneId: scene.id,
    generationJobId: "prep",
    storageKey,
    mimeType,
    metadata: { shotIndex, shotCount: 2 },
  });
  // Submit the assets in reverse order to exercise the metadata-based ordering.
  const result = await renderShortVideo({
    ...bins,
    storage,
    script: { id: "script", projectId: "project", scenes: [scene] },
    assets: [
      shot(1, "VIDEO_CLIP", "closing.mp4", "video/mp4"),
      shot(0, "IMAGE", "opening.png", "image/png"),
      {
        type: "AUDIO",
        status: "READY",
        scriptSceneId: scene.id,
        storageKey: audioAsset.storageKey,
        metadata: { durationMs: audio.durationMs },
      },
    ],
    videoId: "cut",
    options: { renderMode: "cinematic", width: 360, height: 640, preset: "ultrafast" },
  });
  assert.ok(Math.abs(result.probe.durationMs - audio.durationMs) < 100);
  assert.equal(result.probe.audioCodec, "aac");
  const readPixel = async (seconds) => {
    const { stdout } = await ffmpeg([
      "-ss",
      String(seconds),
      "-i",
      result.storageKey,
      "-frames:v",
      "1",
      "-vf",
      "crop=2:2:0:0,format=rgb24",
      "-c:v",
      "rawvideo",
      "-threads",
      "1",
      "-f",
      "rawvideo",
      "pipe:1",
    ]);
    assert.equal(stdout.length, 12);
    return [...stdout.subarray(0, 3)];
  };
  const [firstRed, , firstBlue] = await readPixel(0);
  const [preCutRed, , preCutBlue] = await readPixel(0.9);
  const [laterRed, , laterBlue] = await readPixel(1.25);
  const [lastRed, , lastBlue] = await readPixel(2.55);
  assert.ok(
    firstRed > 200 && firstBlue < 40,
    `expected red first frame, got ${firstRed}/${firstBlue}`,
  );
  assert.ok(preCutRed > 200 && preCutBlue < 40);
  assert.ok(
    laterBlue > 200 && laterRed < 40,
    `expected blue second shot, got ${laterRed}/${laterBlue}`,
  );
  assert.ok(lastBlue > 200 && lastRed < 40);
});
