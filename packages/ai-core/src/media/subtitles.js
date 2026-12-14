import { subtitleTrackSchema } from "./schemas.js";

function pad(value, length = 2) {
  return String(value).padStart(length, "0");
}

/**
 * Formats milliseconds into SRT or WebVTT timestamps.
 * @param {number} ms
 * @param {"," | "."} separator
 */
export function formatTimestamp(ms, separator = ".") {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1_000);
  const millis = safeMs % 1_000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

/**
 * Splits narration text into readable short-form caption chunks (typically 3-5 words).
 * @param {string} text
 * @param {{ maxWordsPerCue?: number, maxCharsPerCue?: number }} [options]
 */
export function splitCaptionChunks(text, { maxWordsPerCue = 3, maxCharsPerCue = 22 } = {}) {
  const words = String(text ?? "")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length) return [];

  const chunks = [];
  let current = [];

  for (const word of words) {
    const candidate = [...current, word].join(" ");
    const endsSentence = /[.!?]$/u.test(word);
    const endsClause = /[,;:]$/u.test(word);

    if (
      current.length > 0 &&
      (current.length >= maxWordsPerCue || candidate.length > maxCharsPerCue)
    ) {
      chunks.push(current.join(" "));
      current = [word];
    } else {
      current.push(word);
    }

    if ((endsSentence || (endsClause && current.length >= 3)) && current.length > 0) {
      chunks.push(current.join(" "));
      current = [];
    }
  }

  if (current.length > 0) chunks.push(current.join(" "));
  return chunks;
}

/**
 * Generates deterministic timed subtitle cues across ordered scenes using actual TTS
 * audio durations when available, falling back to each scene's planned duration.
 * @param {{
 *   scenes: Array<{ id: string, sceneNumber: number, duration: number, narration: string }>,
 *   sceneDurationsMs?: Map<string, number> | Record<string, number>,
 *   maxWordsPerCue?: number,
 * }} input
 */
export function generateSceneSubtitleCues({ scenes, sceneDurationsMs = {}, maxWordsPerCue = 3 }) {
  const getDurationMs = (scene) => {
    const override =
      sceneDurationsMs instanceof Map
        ? sceneDurationsMs.get(scene.id)
        : sceneDurationsMs?.[scene.id];
    if (Number.isFinite(override) && override > 0) return Math.round(override);
    return Math.max(500, Math.round(scene.duration * 1_000));
  };

  const cues = [];
  let cursorMs = 0;

  for (const scene of scenes) {
    const sceneDurationMs = getDurationMs(scene);
    const chunks = splitCaptionChunks(scene.narration, { maxWordsPerCue });
    if (!chunks.length) {
      cursorMs += sceneDurationMs;
      continue;
    }

    const weights = chunks.map((chunk) => Math.max(1, chunk.replace(/\s+/gu, "").length));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let sceneOffset = 0;

    for (let i = 0; i < chunks.length; i += 1) {
      const startMs = cursorMs + sceneOffset;
      const isLast = i === chunks.length - 1;
      const rawSlice = isLast
        ? sceneDurationMs - sceneOffset
        : Math.max(200, Math.round((weights[i] / totalWeight) * sceneDurationMs));
      const endMs = Math.max(
        startMs + 1,
        cursorMs + Math.min(sceneDurationMs, sceneOffset + rawSlice),
      );
      cues.push({
        index: cues.length + 1,
        sceneId: scene.id,
        sceneNumber: scene.sceneNumber,
        startMs,
        endMs,
        text: chunks[i],
      });
      sceneOffset = endMs - cursorMs;
    }

    cursorMs += sceneDurationMs;
  }

  return subtitleTrackSchema.parse({
    totalDurationMs: Math.max(1, cursorMs),
    cueCount: cues.length,
    cues,
  });
}

/**
 * Formats subtitle cues into standard SubRip (.srt) text.
 * @param {Array<{ index: number, startMs: number, endMs: number, text: string }>} cues
 */
export function formatSrt(cues) {
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatTimestamp(cue.startMs, ",")} --> ${formatTimestamp(cue.endMs, ",")}\n${cue.text}\n`,
    )
    .join("\n");
}

/**
 * Formats subtitle cues into WebVTT (.vtt) text.
 * @param {Array<{ startMs: number, endMs: number, text: string }>} cues
 */
export function formatVtt(cues) {
  const body = cues
    .map(
      (cue) =>
        `${formatTimestamp(cue.startMs, ".")} --> ${formatTimestamp(cue.endMs, ".")}\n${cue.text}\n`,
    )
    .join("\n");
  return `WEBVTT\n\n${body}`;
}
