/**
 * Turns a validated script request into a consistent writing brief before provider prompting.
 * This deterministic pass adds no model calls, latency, or provider-specific behavior.
 */
export function optimizeScriptPrompt(request, wordsPerMinute = 145) {
  const { topic, config } = request;
  const sceneArc = Array.from({ length: config.sceneCount }, (_, index) => {
    if (index === 0) return "Open with a concrete hook and establish the central question.";
    if (index === config.sceneCount - 1) {
      return config.includeCallToAction
        ? "Pay off the opening question with a concise takeaway, then deliver the requested call to action."
        : "Pay off the opening question with a concise, memorable takeaway.";
    }
    if (index === 1) return "Give only the context needed to understand the topic and stakes.";
    return "Advance the explanation with one distinct detail or example; do not repeat earlier scenes.";
  });

  return {
    version: "shorts-script-v1",
    objective: `Create an original ${config.targetDuration}-second YouTube Short about ${topic}.`,
    audience: config.targetAudience,
    voice: {
      language: config.language,
      tone: config.tone,
      style: config.style,
      category: config.category,
    },
    creativeDirection: [
      "Start with a specific, curiosity-driven idea rather than a greeting or generic claim.",
      "Make each scene add new information and connect naturally to the next.",
      "Use vivid but speakable language; prefer concrete explanation over hype or filler.",
      "Close the loop from the opening hook before ending.",
    ],
    sceneArc,
    factualGuardrails: [
      "Do not invent statistics, quotations, named studies, or precise claims.",
      "Use cautious wording when a detail is uncertain; this workflow does not perform research.",
    ],
    outputTargets: {
      sceneCount: config.sceneCount,
      durationSeconds: config.targetDuration,
      secondsPerScene: Array.from({ length: config.sceneCount }, (_, index) => {
        const base = Math.floor(config.targetDuration / config.sceneCount);
        return base + (index < config.targetDuration % config.sceneCount ? 1 : 0);
      }),
      approximateNarrationWords: Math.round((config.targetDuration * wordsPerMinute) / 60),
      includeCallToAction: config.includeCallToAction,
      callToActionPreference: config.includeCallToAction
        ? config.callToActionPreference || "Use a concise, natural call to action."
        : null,
    },
  };
}
