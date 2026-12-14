function pad(value, length = 2) {
  return String(value).padStart(length, "0");
}

function formatAssTime(ms) {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const centis = Math.floor((safe % 1_000) / 10);
  return `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centis)}`;
}

function escapeAssText(text) {
  return String(text ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("{", "(")
    .replaceAll("}", ")")
    .replaceAll("\n", "\\N");
}

function styleKineticWords(text) {
  const words = String(text ?? "")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length) return "";
  if (words.length === 1) {
    return `{\\1c&H004FD5FF&}${escapeAssText(words[0].toUpperCase())}`;
  }
  const lastIdx = words.length - 1;
  return words
    .map((word, idx) => {
      const upper = escapeAssText(word.toUpperCase());
      return idx === lastIdx ? `{\\1c&H004FD5FF&}${upper}{\\1c&H00FFFFFF&}` : upper;
    })
    .join(" ");
}

/**
 * Generates an ASS subtitle file tuned for high-contrast 9:16 YouTube Shorts captions
 * with pop-in kinetic scaling and keyword emphasis.
 * @param {Array<{ startMs: number, endMs: number, text: string }>} cues
 * @param {{ width?: number, height?: number }} [options]
 */
export function formatAssSubtitles(cues, { width = 1080, height = 1920 } = {}) {
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: ShortsCaption,Arial,74,&H00FFFFFF,&H004FD5FF,&H000D0F16,&HA0000000,-1,0,0,0,100,100,1,0,1,7,3,2,64,64,310,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = cues.map((cue) => {
    const popTag = "{\\an2\\fscx114\\fscy114\\t(0,95,\\fscx100\\fscy100)}";
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},ShortsCaption,,0,0,0,,${popTag}${styleKineticWords(cue.text)}`;
  });

  return `${[...header, ...events].join("\n")}\n`;
}
