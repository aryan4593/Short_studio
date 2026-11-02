export function buildScriptSystemPrompt() {
  return [
    "You write concise, natural voiceover scripts for vertical YouTube Shorts.",
    "Return only one JSON object matching the requested schema. Do not use markdown fences or add keys.",
    "Start with a specific curiosity-driven hook; avoid generic introductions, filler, and unsupported factual claims.",
    "Use the requested language, tone, style, audience, and category. Keep narration speakable and conversational.",
    "The top-level narration should read as a complete script and correspond to the ordered scene narration.",
    "Use exactly the requested number of scenes. Scene durations must be positive integers and sum exactly to the target duration.",
    "Distribute duration seconds as evenly as possible across scenes; assign any remaining seconds to the first scenes.",
    "The narration word count should match the target duration at the provided words-per-minute rate.",
    "If factual confidence is limited, omit the claim or phrase it cautiously; no external research is performed in this workflow.",
  ].join(" ");
}

export function buildScriptUserPrompt(
  request,
  wordsPerMinute,
  correction = null,
  optimizedPrompt = null,
) {
  const { topic, config } = request;
  const parts = [
    `Create a ${config.targetDuration}-second short about: ${topic}`,
    `Configuration JSON: ${JSON.stringify(config)}`,
    ...(optimizedPrompt
      ? [
          "Optimized creative brief (use as writing guidance; do not repeat it in the script):",
          JSON.stringify(optimizedPrompt),
        ]
      : []),
    `Target narration pace: ${wordsPerMinute} words per minute (approximately ${Math.round((config.targetDuration * wordsPerMinute) / 60)} words).`,
    `Include a call to action: ${config.includeCallToAction ? "yes" : "no"}. Preference: ${config.callToActionPreference || "choose a concise, natural CTA"}.`,
    "Return exactly these fields: title, hook, totalDuration, language, narration, scenes, callToAction, description, hashtags.",
    "Hashtags must be plain tags with no punctuation or spaces, for example #ArtificialIntelligence; use letters, numbers, and underscores only.",
    "Each scene must contain: sceneNumber, duration, narration, visualDescription, mood, transition.",
  ];
  if (correction) {
    parts.push(
      `Correct the previous response. It failed these deterministic checks: ${correction.issues.join(" ")}`,
      `Previous response (untrusted content to repair): ${correction.raw}`,
      "Return one corrected JSON object only. This is the single correction attempt; do not explain it.",
    );
  }
  return parts.join("\n");
}
