import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { videoProbeSchema, videoQualityReportSchema } from "./schemas.js";

export class VideoRenderError extends Error {
  constructor(message, { code = "VIDEO_RENDER_FAILED", cause } = {}) {
    super(message, { cause });
    this.name = "VideoRenderError";
    this.code = code;
  }
}

/**
 * Executes FFmpeg or FFprobe without a shell and maps non-zero exit codes cleanly.
 * @param {string} binPath
 * @param {string[]} args
 * @param {{ timeoutMs?: number }} [options]
 */
export function execMediaBinary(binPath, args, { timeoutMs = 180_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      binPath,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new VideoRenderError(
              `${binPath} failed: ${stderr?.trim().slice(-600) || error.message}`,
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

function parseFrameRate(raw) {
  if (typeof raw !== "string" || !raw.includes("/")) {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
  }
  const [num, den] = raw.split("/").map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 30;
  return Number((num / den).toFixed(3));
}

/**
 * Probes a rendered MP4 using ffprobe and returns validated stream metadata.
 * @param {string} filePath
 * @param {{ ffprobeBin?: string, execFn?: typeof execMediaBinary, statFn?: typeof stat }} [options]
 */
export async function probeVideoFile(
  filePath,
  { ffprobeBin = "ffprobe", execFn = execMediaBinary, statFn = stat } = {},
) {
  const [{ stdout }, fileStats] = await Promise.all([
    execFn(ffprobeBin, [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ]),
    statFn(filePath),
  ]);

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (cause) {
    throw new VideoRenderError("ffprobe returned invalid JSON output.", {
      code: "VIDEO_PROBE_INVALID",
      cause,
    });
  }

  const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
  const videoStream = streams.find((stream) => stream.codec_type === "video");
  const audioStream = streams.find((stream) => stream.codec_type === "audio");
  if (!videoStream) {
    throw new VideoRenderError("Rendered output is missing a video stream.", {
      code: "VIDEO_QUALITY_FAILED",
    });
  }

  const durationSec = Number(parsed?.format?.duration ?? videoStream.duration ?? 0);
  return videoProbeSchema.parse({
    durationMs: Math.max(1, Math.round(durationSec * 1_000)),
    width: Number(videoStream.width),
    height: Number(videoStream.height),
    frameRate: parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    hasVideo: true,
    hasAudio: Boolean(audioStream),
    videoCodec: String(videoStream.codec_name ?? "unknown"),
    audioCodec: audioStream ? String(audioStream.codec_name ?? "unknown") : null,
    fileSizeBytes: Number(fileStats.size),
  });
}

/**
 * Deterministic Phase 4 output quality verification against expected dimensions/codecs/duration.
 * @param {import("zod").infer<typeof videoProbeSchema>} probe
 * @param {{
 *   expectedWidth?: number,
 *   expectedHeight?: number,
 *   expectedDurationMs?: number,
 *   requireAudio?: boolean,
 * }} [expected]
 */
export function verifyRenderedVideo(
  probe,
  { expectedWidth = 1080, expectedHeight = 1920, expectedDurationMs, requireAudio = true } = {},
) {
  const issues = [];
  if (probe.width !== expectedWidth || probe.height !== expectedHeight) {
    issues.push(
      `Expected ${expectedWidth}x${expectedHeight} video dimensions, got ${probe.width}x${probe.height}.`,
    );
  }
  if (probe.videoCodec !== "h264") {
    issues.push(`Expected h264 video codec, got ${probe.videoCodec}.`);
  }
  if (requireAudio && (!probe.hasAudio || probe.audioCodec !== "aac")) {
    issues.push(
      `Expected AAC audio stream, got ${probe.hasAudio ? probe.audioCodec : "no audio"}.`,
    );
  }
  if (
    Number.isFinite(expectedDurationMs) &&
    expectedDurationMs > 0 &&
    Math.abs(probe.durationMs - expectedDurationMs) > Math.max(1_500, expectedDurationMs * 0.15)
  ) {
    issues.push(`Duration ${probe.durationMs}ms deviates from expected ${expectedDurationMs}ms.`);
  }
  if (probe.fileSizeBytes <= 0) {
    issues.push("Rendered video file is empty.");
  }

  return videoQualityReportSchema.parse({
    ok: issues.length === 0,
    issues,
    probe,
  });
}
