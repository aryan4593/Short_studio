import { execFile } from "node:child_process";
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createPcmWavBuffer } from "@shorts/ai-providers";
import { videoRenderOptionsSchema } from "@shorts/shared/jobs";
import {
  VideoRenderError,
  execMediaBinary,
  probeVideoFile,
  verifyRenderedVideo,
} from "./ffmpegRunner.js";
import { formatAssSubtitles } from "./subtitlesAss.js";

const fontSizePx = {
  xs: 28,
  sm: 34,
  md: 42,
  lg: 50,
  xl: 60,
  "2xl": 72,
  "3xl": 92,
};

const candidateFonts = [
  "C:\\Windows\\Fonts\\arialbd.ttf",
  "C:\\Windows\\Fonts\\arial.ttf",
  "C:\\Windows\\Fonts\\segoeuib.ttf",
  "C:\\Windows\\Fonts\\segoeui.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
];

async function findSystemFont() {
  for (const fontPath of candidateFonts) {
    try {
      await access(fontPath);
      return fontPath;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function toFfmpegColor(hex, alpha) {
  const clean = String(hex ?? "#101522")
    .replace("#", "")
    .slice(0, 6);
  const valid = /^[0-9a-fA-F]{6}$/u.test(clean) ? clean : "101522";
  return alpha === undefined ? `0x${valid}` : `0x${valid}@${Number(alpha).toFixed(2)}`;
}

function wrapText(text, maxChars = 24) {
  const words = String(text ?? "")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length) return "";
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 5).join("\n");
}

function runFfmpegInDir(binPath, args, cwd, timeoutMs = 240_000) {
  return new Promise((resolve, reject) => {
    execFile(
      binPath,
      args,
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new VideoRenderError(
              `${binPath} failed: ${stderr?.trim().slice(-800) || error.message}`,
              {
                code: error.killed ? "VIDEO_RENDER_TIMEOUT" : "VIDEO_BINARY_ERROR",
                cause: error,
              },
            ),
          );
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

function resolveBackgroundPalette(composition) {
  const palette = composition?.visualContinuity?.palette ?? {
    background: "#101522",
    foreground: "#F5F7FF",
    primary: "#6478FF",
    accent: "#3DD6C6",
  };
  const bg = composition?.background;
  let base = palette.background;
  let secondary = palette.primary;
  if (bg?.type === "solid") base = bg.color;
  else if (bg?.type === "gradient") {
    base = bg.startColor;
    secondary = bg.endColor;
  } else if (bg?.type === "layered" && Array.isArray(bg.layers)) {
    const first = bg.layers[0];
    base = first?.color ?? first?.startColor ?? first?.baseColor ?? palette.background;
    secondary = first?.endColor ?? palette.primary;
  } else if (bg?.baseColor || bg?.backgroundColor) {
    base = bg.baseColor ?? bg.backgroundColor;
  }
  return { palette, base, secondary };
}

function isRasterImageMime(mimeType) {
  return ["image/jpeg", "image/png", "image/webp"].includes(String(mimeType ?? "").toLowerCase());
}

function isVideoClipMime(mimeType) {
  return ["video/mp4", "video/webm", "video/quicktime"].includes(
    String(mimeType ?? "").toLowerCase(),
  );
}

function mimeToExt(mimeType) {
  const map = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  return map[String(mimeType ?? "").toLowerCase()] ?? "png";
}

function findPrimaryRasterBackgroundId(composition) {
  if (composition?.background?.type === "image") {
    return composition.background.asset?.storageAssetId ?? null;
  }
  for (const layer of composition?.background?.layers ?? []) {
    if (layer?.type === "image" && layer.asset?.storageAssetId) {
      return layer.asset.storageAssetId;
    }
  }
  for (const el of composition?.elements ?? []) {
    if ((el.type === "image" || el.type === "background") && el.asset?.storageAssetId) {
      return el.asset.storageAssetId;
    }
  }
  return null;
}

function findSceneVideoClipRecord(sceneId, assets) {
  return (assets ?? []).find(
    (asset) =>
      asset?.type === "VIDEO_CLIP" &&
      asset.status === "READY" &&
      asset.scriptSceneId === sceneId &&
      asset.metadata?.shotIndex !== 1 &&
      asset.storageKey &&
      isVideoClipMime(asset.mimeType ?? "video/mp4"),
  );
}

function findSceneRasterRecord(sceneId, composition, assetById, assets) {
  const rasterAssetId = findPrimaryRasterBackgroundId(composition);
  const fromComposition = rasterAssetId ? assetById.get(rasterAssetId) : null;
  if (fromComposition?.storageKey && isRasterImageMime(fromComposition.mimeType)) {
    return fromComposition;
  }
  return (assets ?? []).find(
    (asset) =>
      asset?.type === "IMAGE" &&
      asset.status === "READY" &&
      asset.scriptSceneId === sceneId &&
      asset.metadata?.shotIndex !== 1 &&
      asset.storageKey &&
      isRasterImageMime(asset.mimeType),
  );
}

function isVideoClipRecord(asset) {
  return asset.type === "VIDEO_CLIP" && isVideoClipMime(asset.mimeType ?? "video/mp4");
}

function findSceneShots(sceneId, assets) {
  const shots = (assets ?? []).filter(
    (asset) =>
      asset?.status === "READY" &&
      asset.scriptSceneId === sceneId &&
      asset.storageKey &&
      [0, 1].includes(asset.metadata?.shotIndex) &&
      (isVideoClipRecord(asset) || (asset.type === "IMAGE" && isRasterImageMime(asset.mimeType))),
  );
  const opening = shots.find((shot) => shot.metadata.shotIndex === 0);
  const closing = shots.find(
    (shot) =>
      shot.metadata.shotIndex === 1 &&
      (!opening?.generationJobId ||
        !shot.generationJobId ||
        shot.generationJobId === opening.generationJobId),
  );
  return [opening, closing].filter(Boolean);
}

async function stageVisual(asset, name, storage, tempDir) {
  if (!asset) return null;
  const isVideo = isVideoClipRecord(asset);
  const filename = `${name}.${mimeToExt(asset.mimeType ?? "video/mp4")}`;
  try {
    const bytes = await storage.getObject(asset.storageKey);
    await writeFile(path.join(tempDir, filename), bytes);
    return { filename, isVideo };
  } catch {
    return null;
  }
}

function buildKenBurnsFilters({ sceneIndex, width, height, totalFrames, fps }) {
  const frames = Math.max(1, totalFrames);
  const variant = sceneIndex % 4;
  let zoomExpr = "min(zoom+0.0009,1.14)";
  let xExpr = "iw/2-(iw/zoom/2)";
  let yExpr = "ih/2-(ih/zoom/2)";

  if (variant === 1) {
    // Gentle zoom-out from 1.14 toward 1.0
    zoomExpr = `max(1.0,1.14-(0.14*(on/${frames})))`;
  } else if (variant === 2) {
    // Subtle slow pan left-to-right at 1.10x zoom
    zoomExpr = "1.10";
    xExpr = `(iw-iw/zoom)*(on/${frames})`;
    yExpr = "(ih-ih/zoom)/2";
  } else if (variant === 3) {
    // Subtle slow pan right-to-left at 1.10x zoom
    zoomExpr = "1.10";
    xExpr = `(iw-iw/zoom)*(1-(on/${frames}))`;
    yExpr = "(ih-ih/zoom)/2";
  }

  return [
    `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase`,
    `crop=${width * 2}:${height * 2}`,
    `zoompan=z='${zoomExpr}':x='${xExpr}':y='${yExpr}':d=${frames}:s=${width}x${height}:fps=${fps}`,
  ];
}

function visualInput({ filename, isVideo }) {
  return isVideo ? ["-stream_loop", "-1", "-i", filename] : ["-loop", "1", "-i", filename];
}

function buildVisualFilters({ isVideo, width, height, fps, totalFrames, sceneIndex }) {
  return isVideo
    ? [
        `scale=${width}:${height}:force_original_aspect_ratio=increase`,
        `crop=${width}:${height}`,
        "setsar=1",
        `fps=${fps}`,
      ]
    : [...buildKenBurnsFilters({ sceneIndex, width, height, totalFrames, fps }), "setsar=1"];
}

async function buildCinematicOverlayFilters({
  scene,
  sceneIndex,
  durationSec,
  width,
  height,
  tempDir,
  hasFontFile,
  hasVisualMedia,
  burnSubtitles,
  fade,
}) {
  const filters = [];
  const fontPrefix = hasFontFile ? "fontfile=Arial.ttf:" : "";

  if (burnSubtitles) {
    // Subtle bottom readability gradient band only where kinetic captions sit
    filters.push(`drawbox=x=0:y=${height - 460}:w=${width}:h=460:color=0x000000@0.32:t=fill`);
  }

  if (!hasVisualMedia && scene?.narration) {
    await addTextLayer({
      filters,
      tempDir,
      fileId: `s${sceneIndex}-cinematic-text`,
      text: wrapText(scene.narration, 22),
      fontPrefix,
      color: "0xF5F7FF",
      size: 52,
      xExpr: `${width / 2}-text_w/2`,
      yExpr: `${Math.round(height * 0.42)}-text_h/2`,
    });
  }

  if (fade) {
    const fadeOutStart = Math.max(0.2, Number(durationSec) - 0.2).toFixed(2);
    filters.push(`fade=t=in:st=0:d=0.20`, `fade=t=out:st=${fadeOutStart}:d=0.20`);
  }
  return filters;
}

async function addTextLayer({
  filters,
  tempDir,
  fileId,
  text,
  fontPrefix,
  color,
  size,
  xExpr,
  yExpr,
  slideIn = true,
  delaySec = 0,
}) {
  if (!text) return;
  const textFile = `${fileId}.txt`;
  await writeFile(path.join(tempDir, textFile), text, "utf8");
  const animatedY = slideIn
    ? `${yExpr}+if(lt(t\\,${delaySec.toFixed(2)})\\,36\\,if(lt(t\\,${(delaySec + 0.32).toFixed(2)})\\,36*(1-(t-${delaySec.toFixed(2)})/0.32)\\,0))`
    : yExpr;
  const alphaExpr = `if(lt(t\\,${delaySec.toFixed(2)})\\,0\\,min(1\\,(t-${delaySec.toFixed(2)})/0.25))`;
  filters.push(
    `drawtext=${fontPrefix}textfile=${textFile}:fontcolor=${color}:fontsize=${size}:x=${xExpr}:y='${animatedY}':alpha='${alphaExpr}':line_spacing=12:shadowcolor=0x000000@0.35:shadowx=0:shadowy=3`,
  );
}

async function buildSceneOverlayFilters({
  composition,
  scene,
  sceneIndex,
  sceneCount,
  durationSec,
  width,
  height,
  tempDir,
  hasFontFile,
}) {
  const { palette, secondary } = resolveBackgroundPalette(composition);
  const filters = [];
  const elements = [...(composition?.elements ?? [])].sort(
    (a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0),
  );
  const fontPrefix = hasFontFile ? "fontfile=Arial.ttf:" : "";
  const primaryHex = toFfmpegColor(palette.primary, 0.22);
  const accentHex = toFfmpegColor(palette.accent, 0.85);
  const accentSoft = toFfmpegColor(palette.accent, 0.16);
  const fgHex = toFfmpegColor(palette.foreground);
  const secondarySoft = toFfmpegColor(secondary, 0.14);

  // Subtle ambient header/footer glow bands + grid framing for high-contrast depth
  filters.push(`drawbox=x=0:y=0:w=${width}:h=320:color=${secondarySoft}:t=fill`);
  filters.push(`drawbox=x=0:y=${height - 380}:w=${width}:h=380:color=0x080A10@0.55:t=fill`);
  filters.push(
    `drawbox=x=64:y=150:w=${width - 128}:h=${height - 520}:color=${toFfmpegColor(palette.foreground, 0.08)}:t=2`,
  );

  // Top progress bar across the scene
  filters.push(
    `drawbox=x=64:y=92:w=${width - 128}:h=10:color=${toFfmpegColor(palette.foreground, 0.15)}:t=fill`,
  );
  const segmentTrackW = Math.round((width - 128) / Math.max(1, sceneCount));
  const filledTrackW = Math.min(width - 128, segmentTrackW * (sceneIndex + 1));
  filters.push(`drawbox=x=64:y=92:w=${filledTrackW}:h=10:color=${accentHex}:t=fill`);

  // Scene pill badge
  await addTextLayer({
    filters,
    tempDir,
    fileId: `s${sceneIndex}-badge`,
    text: `STEP ${sceneIndex + 1} OF ${sceneCount}`,
    fontPrefix,
    color: toFfmpegColor(palette.accent),
    size: 26,
    xExpr: "84",
    yExpr: "118",
    slideIn: false,
  });

  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    const cx = Math.round(((el.position?.x ?? 50) / 100) * width);
    const cy = Math.round(((el.position?.y ?? 50) / 100) * height);
    const ew = Math.max(60, Math.round(((el.dimensions?.width ?? 60) / 100) * width));
    const eh = Math.max(56, Math.round(((el.dimensions?.height ?? 16) / 100) * height));
    const left = Math.max(48, Math.min(width - ew - 48, Math.round(cx - ew / 2)));
    const top = Math.max(170, Math.min(height - eh - 390, Math.round(cy - eh / 2)));

    if (el.type === "shape") {
      const fill = toFfmpegColor(el.style?.fill ?? palette.primary, el.style?.opacity ?? 0.22);
      filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${fill}:t=fill`);
      continue;
    }

    if (el.type === "text" && el.content) {
      const size = fontSizePx[el.style?.size] ?? 46;
      const maxChars = Math.max(14, Math.floor(ew / (size * 0.52)));
      const wrapped = wrapText(el.content, maxChars);
      if (!wrapped) continue;
      if (el.style?.backgroundColor) {
        const bg = toFfmpegColor(el.style.backgroundColor, 0.9);
        filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${bg}:t=fill`);
      } else if (el.templateRole === "title") {
        filters.push(`drawbox=x=${cx - 90}:y=${top + eh + 12}:w=180:h=8:color=${accentHex}:t=fill`);
      }
      await addTextLayer({
        filters,
        tempDir,
        fileId: `s${sceneIndex}-el${i}`,
        text: wrapped,
        fontPrefix,
        color: toFfmpegColor(el.style?.color ?? palette.foreground),
        size,
        xExpr: `${cx}-text_w/2`,
        yExpr: `${cy}-text_h/2`,
        delaySec: Math.min(0.4, i * 0.08),
      });
      continue;
    }

    if (el.type === "device") {
      const frameColor = toFfmpegColor(el.style?.frameColor ?? "#171923", 0.96);
      const screenColor = toFfmpegColor(el.style?.screenColor ?? palette.background, 0.95);
      filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${frameColor}:t=fill`);
      filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${accentHex}:t=4`);
      filters.push(
        `drawbox=x=${left + 20}:y=${top + 66}:w=${ew - 40}:h=${eh - 92}:color=${screenColor}:t=fill`,
      );
      filters.push(`drawbox=x=${left + 32}:y=${top + 22}:w=18:h=18:color=0xEF4444:t=fill`);
      filters.push(`drawbox=x=${left + 62}:y=${top + 22}:w=18:h=18:color=0xF59E0B:t=fill`);
      filters.push(`drawbox=x=${left + 92}:y=${top + 22}:w=18:h=18:color=0x10B981:t=fill`);
      const screenBody = [el.screen?.title, el.screen?.text].filter(Boolean).join("\n\n");
      await addTextLayer({
        filters,
        tempDir,
        fileId: `s${sceneIndex}-dev${i}`,
        text: wrapText(screenBody || "Code Editor", 20),
        fontPrefix,
        color: fgHex,
        size: 38,
        xExpr: `${cx}-text_w/2`,
        yExpr: `${top + Math.round(eh * 0.45)}-text_h/2`,
        delaySec: 0.1,
      });
      continue;
    }

    if (el.type === "diagram") {
      const nodes = (el.nodes ?? []).slice(0, 6);
      const nodeCount = Math.max(1, nodes.length);
      const gap = 22;
      const cardH = Math.min(130, Math.floor((eh - gap * (nodeCount - 1)) / nodeCount));
      const cardW = Math.min(860, ew);
      const cardLeft = Math.round(cx - cardW / 2);

      for (let n = 0; n < nodes.length; n += 1) {
        const ny = top + n * (cardH + gap);
        filters.push(
          `drawbox=x=${cardLeft}:y=${ny}:w=${cardW}:h=${cardH}:color=${primaryHex}:t=fill`,
        );
        filters.push(`drawbox=x=${cardLeft}:y=${ny}:w=10:h=${cardH}:color=${accentHex}:t=fill`);
        filters.push(
          `drawbox=x=${cardLeft}:y=${ny}:w=${cardW}:h=${cardH}:color=${toFfmpegColor(palette.primary, 0.55)}:t=2`,
        );
        if (n < nodes.length - 1) {
          filters.push(
            `drawbox=x=${cx - 3}:y=${ny + cardH}:w=6:h=${gap}:color=${accentHex}:t=fill`,
          );
        }
        await addTextLayer({
          filters,
          tempDir,
          fileId: `s${sceneIndex}-diag${i}-n${n}`,
          text: `${n + 1}. ${nodes[n].label.replace(/\s+/gu, " ").slice(0, 34)}`,
          fontPrefix,
          color: fgHex,
          size: 34,
          xExpr: `${cardLeft + 36}`,
          yExpr: `${Math.round(ny + cardH / 2)}-text_h/2`,
          delaySec: Math.min(0.8, n * 0.12),
        });
      }
      continue;
    }

    if (el.type === "icon") {
      filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${accentSoft}:t=fill`);
      filters.push(`drawbox=x=${left}:y=${top}:w=${ew}:h=${eh}:color=${accentHex}:t=3`);
      const label = wrapText(el.label || el.iconName, 20);
      await addTextLayer({
        filters,
        tempDir,
        fileId: `s${sceneIndex}-icon${i}`,
        text: label.toUpperCase(),
        fontPrefix,
        color: fgHex,
        size: 38,
        xExpr: `${cx}-text_w/2`,
        yExpr: `${cy}-text_h/2`,
        delaySec: 0.1,
      });
    }
  }

  // Fallback narration headline if scene has no visual text elements
  if (!elements.some((el) => el.type === "text" || el.type === "diagram" || el.type === "device")) {
    await addTextLayer({
      filters,
      tempDir,
      fileId: `s${sceneIndex}-fallback`,
      text: wrapText(scene.narration, 22),
      fontPrefix,
      color: fgHex,
      size: 54,
      xExpr: `${width / 2}-text_w/2`,
      yExpr: `${Math.round(height * 0.44)}-text_h/2`,
    });
  }

  // Smooth fade-in/fade-out per scene while keeping exact scene duration for A/V sync
  const fadeOutStart = Math.max(0.2, Number(durationSec) - 0.16).toFixed(2);
  filters.push(`fade=t=in:st=0:d=0.16`, `fade=t=out:st=${fadeOutStart}:d=0.16`);

  return filters;
}

/**
 * Renders an approved script + Phase 3A visual compositions + Phase 3B audio/subtitles
 * into a verified 1080x1920 30fps H.264/AAC MP4 stored in the configured asset storage.
 */
export async function renderShortVideo({
  script,
  compositions,
  assets,
  storage,
  videoId,
  ffmpegBin = "ffmpeg",
  ffprobeBin = "ffprobe",
  options = {},
  onProgress,
  execInDirFn = runFfmpegInDir,
  probeFn = probeVideoFile,
}) {
  const parsedOptions = videoRenderOptionsSchema.parse(options);
  const { renderMode, width, height, fps, burnSubtitles, includeAudio, preset, crf } =
    parsedOptions;

  if (!script?.scenes?.length) {
    throw new VideoRenderError("Script has no scenes to render.", { code: "VIDEO_NO_SCENES" });
  }

  const compositionByScene = new Map(
    (compositions ?? [])
      .filter((item) => item?.status === "READY" && item?.composition)
      .map((item) => [item.scriptSceneId, item.composition]),
  );
  const assetById = new Map((assets ?? []).map((asset) => [asset.id, asset]));
  const audioByScene = new Map(
    (assets ?? [])
      .filter((asset) => asset.type === "AUDIO" && asset.status === "READY" && asset.scriptSceneId)
      .map((asset) => [asset.scriptSceneId, asset]),
  );
  const subtitleAsset = (assets ?? []).find(
    (asset) => asset.type === "SUBTITLE" && asset.status === "READY",
  );

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "shorts-render-"));

  try {
    const systemFont = await findSystemFont();
    let hasFontFile = false;
    if (systemFont) {
      await copyFile(systemFont, path.join(tempDir, "Arial.ttf"));
      hasFontFile = true;
    }

    const segmentFiles = [];
    let expectedTotalMs = 0;

    for (let index = 0; index < script.scenes.length; index += 1) {
      const scene = script.scenes[index];
      const storedComposition = compositionByScene.get(scene.id) ?? null;
      const composition = storedComposition ?? {
        sceneId: scene.id,
        duration: scene.duration,
        visualContinuity: {
          palette: {
            background: "#101522",
            foreground: "#F5F7FF",
            primary: "#6478FF",
            accent: "#3DD6C6",
          },
        },
        background: { type: "solid", color: "#101522" },
        elements: [
          {
            id: "fallback-narration",
            type: "text",
            templateRole: "title",
            content: scene.narration,
            position: { x: 50, y: 46 },
            dimensions: { width: 84, height: 30 },
            style: { color: "#F5F7FF", size: "xl", weight: "bold" },
            zIndex: 10,
          },
        ],
        camera: { movement: "static" },
      };

      const audioAsset = includeAudio ? audioByScene.get(scene.id) : null;
      const durationMs = Math.max(
        500,
        Number(audioAsset?.metadata?.durationMs) || Math.round(scene.duration * 1_000),
      );
      expectedTotalMs += durationMs;
      const durationSec = (durationMs / 1_000).toFixed(3);

      const wavFilename = `scene-${index + 1}.wav`;
      const hasRealAudio = Boolean(audioAsset?.storageKey);
      if (hasRealAudio) {
        const wavBytes = await storage.getObject(audioAsset.storageKey);
        await writeFile(path.join(tempDir, wavFilename), wavBytes);
      } else {
        await writeFile(path.join(tempDir, wavFilename), createPcmWavBuffer({ durationMs }));
      }

      const plannedShots = renderMode === "template" ? [] : findSceneShots(scene.id, assets);
      const stagedShots = (
        await Promise.all(
          plannedShots.map((shot) =>
            stageVisual(shot, `s${index}-shot-${shot.metadata.shotIndex}`, storage, tempDir),
          ),
        )
      ).filter(Boolean);
      const primaryVisual =
        stagedShots[0] ??
        (await stageVisual(
          findSceneVideoClipRecord(scene.id, assets),
          `clip-${index + 1}`,
          storage,
          tempDir,
        )) ??
        (await stageVisual(
          findSceneRasterRecord(scene.id, composition, assetById, assets),
          `bg-${index + 1}`,
          storage,
          tempDir,
        ));

      const useCinematic =
        renderMode === "cinematic"
          ? true
          : renderMode === "template"
            ? false
            : Boolean(primaryVisual || !storedComposition);

      const overlayFilters = useCinematic
        ? await buildCinematicOverlayFilters({
            scene,
            sceneIndex: index,
            durationSec,
            width,
            height,
            tempDir,
            hasFontFile,
            hasVisualMedia: Boolean(primaryVisual),
            burnSubtitles,
            fade: stagedShots.length === 0,
          })
        : await buildSceneOverlayFilters({
            composition,
            scene,
            sceneIndex: index,
            sceneCount: script.scenes.length,
            durationSec,
            width,
            height,
            tempDir,
            hasFontFile,
          });

      const segmentFilename = `segment-${index + 1}.mp4`;
      const { base } = resolveBackgroundPalette(composition);
      const bgHex = toFfmpegColor(base);
      const totalFrames = Math.max(1, Math.round((durationMs / 1_000) * fps));

      let inputArgs;
      let filterArgs;
      let videoMap = "0:v:0";
      let audioMap = "1:a:0";
      if (stagedShots.length === 2) {
        inputArgs = stagedShots.flatMap(visualInput);
        const firstFrames = Math.max(1, Math.round(totalFrames * (index === 0 ? 0.4 : 0.5)));
        const frameCounts = [firstFrames, Math.max(1, totalFrames - firstFrames)];
        const graph = stagedShots.map((shot, shotIndex) => {
          const shotFrames = frameCounts[shotIndex];
          const filters = [
            ...buildVisualFilters({
              ...shot,
              width,
              height,
              fps,
              totalFrames: shotFrames,
              sceneIndex: index + shotIndex,
            }),
            `trim=end_frame=${shotFrames}`,
            "setpts=PTS-STARTPTS",
            "format=yuv420p",
          ];
          return `[${shotIndex}:v:0]${filters.join(",")}[shot${shotIndex}]`;
        });
        // Both shots share the original scene WAV, so cuts do not change the caption clock.
        const postCut = [...overlayFilters, `fps=${fps}`, "format=yuv420p"];
        graph.push(`[shot0][shot1]concat=n=2:v=1:a=0,${postCut.join(",")}[scene]`);
        filterArgs = ["-filter_complex", graph.join(";")];
        videoMap = "[scene]";
        audioMap = "2:a:0";
      } else if (primaryVisual) {
        inputArgs = visualInput(primaryVisual);
        const baseFilters = buildVisualFilters({
          ...primaryVisual,
          width,
          height,
          totalFrames,
          fps,
          sceneIndex: index,
        });
        if (!useCinematic && !primaryVisual.isVideo) {
          baseFilters.push(`drawbox=x=0:y=0:w=${width}:h=${height}:color=${bgHex}@0.45:t=fill`);
        }
        filterArgs = ["-vf", [...baseFilters, ...overlayFilters, "format=yuv420p"].join(",")];
      } else {
        inputArgs = [
          "-f",
          "lavfi",
          "-i",
          `color=c=${bgHex}:s=${width}x${height}:d=${durationSec}:r=${fps}`,
        ];
        filterArgs = ["-vf", [...overlayFilters, `fps=${fps}`, "format=yuv420p"].join(",")];
      }

      const audioFilterArgs = hasRealAudio
        ? ["-af", "highpass=f=80,dynaudnorm=f=150:g=15:m=15,volume=1.45,alimiter=limit=0.95"]
        : [];

      await execInDirFn(
        ffmpegBin,
        [
          "-y",
          ...inputArgs,
          "-i",
          wavFilename,
          ...filterArgs,
          "-map",
          videoMap,
          "-map",
          audioMap,
          ...audioFilterArgs,
          "-t",
          durationSec,
          "-c:v",
          "libx264",
          "-preset",
          preset,
          "-crf",
          String(crf),
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-shortest",
          segmentFilename,
        ],
        tempDir,
      );

      segmentFiles.push(segmentFilename);
      if (onProgress) {
        const progress = 20 + Math.round(((index + 1) / script.scenes.length) * 55);
        await onProgress(progress);
      }
    }

    const concatList = segmentFiles.map((file) => `file '${file}'`).join("\n");
    await writeFile(path.join(tempDir, "concat.txt"), `${concatList}\n`, "utf8");

    const concatenatedFilename = "concatenated.mp4";
    await execInDirFn(
      ffmpegBin,
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        "concat.txt",
        "-c:v",
        "libx264",
        "-preset",
        preset,
        "-crf",
        String(crf),
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        concatenatedFilename,
      ],
      tempDir,
    );

    const subtitleCues = subtitleAsset?.metadata?.cues ?? [];
    const finalFilename = "final.mp4";
    if (burnSubtitles && Array.isArray(subtitleCues) && subtitleCues.length > 0) {
      const assText = formatAssSubtitles(subtitleCues, { width, height });
      await writeFile(path.join(tempDir, "subtitles.ass"), assText, "utf8");
      const assFilter = hasFontFile ? "ass=subtitles.ass:fontsdir=." : "ass=subtitles.ass";
      await execInDirFn(
        ffmpegBin,
        [
          "-y",
          "-i",
          concatenatedFilename,
          "-vf",
          assFilter,
          "-c:v",
          "libx264",
          "-preset",
          preset,
          "-crf",
          String(crf),
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "-movflags",
          "+faststart",
          finalFilename,
        ],
        tempDir,
      );
    } else {
      await execInDirFn(
        ffmpegBin,
        ["-y", "-i", concatenatedFilename, "-c", "copy", "-movflags", "+faststart", finalFilename],
        tempDir,
      );
    }

    if (onProgress) await onProgress(90);

    const finalPath = path.join(tempDir, finalFilename);
    const probe = await probeFn(finalPath, {
      ffprobeBin,
      execFn: (bin, args) => execMediaBinary(bin, args),
    });
    const quality = verifyRenderedVideo(probe, {
      expectedWidth: width,
      expectedHeight: height,
      expectedDurationMs: expectedTotalMs,
      requireAudio: true,
    });
    if (!quality.ok) {
      throw new VideoRenderError(`Quality checks failed: ${quality.issues.join(" ")}`, {
        code: "VIDEO_QUALITY_FAILED",
      });
    }

    const videoBytes = await readFile(finalPath);
    const storageKey = `${script.projectId}/${script.id}/videos/${videoId}.mp4`;
    const stored = await storage.putObject({ key: storageKey, body: videoBytes });

    return {
      storageKey: stored.storageKey,
      sizeBytes: stored.sizeBytes,
      mimeType: "video/mp4",
      probe: quality.probe,
      quality,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
