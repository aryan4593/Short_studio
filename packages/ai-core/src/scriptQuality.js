/** A deterministic script quality failure that can be sent through one correction pass. */
export class ScriptQualityError extends Error {
  constructor(issues) {
    super(issues.join(" "));
    this.name = "ScriptQualityError";
    this.issues = issues;
  }
}

export function countWords(text) {
  return text.trim().match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

export function estimateNarrationDuration(narration, wordsPerMinute) {
  return (countWords(narration) / wordsPerMinute) * 60;
}

/** Checks requested timing, scene timing, narration density, and requested CTA deterministically. */
export function validateScriptQuality(script, config, wordsPerMinute = 145) {
  const issues = [];
  const sceneDuration = script.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  if (script.totalDuration !== config.targetDuration) {
    issues.push(`totalDuration must equal the requested ${config.targetDuration} seconds.`);
  }
  if (script.language.toLocaleLowerCase() !== config.language.toLocaleLowerCase()) {
    issues.push(`The script language must match the requested language (${config.language}).`);
  }
  if (sceneDuration !== config.targetDuration) {
    issues.push(
      `Scene durations total ${sceneDuration} seconds; they must total ${config.targetDuration}.`,
    );
  }
  if (script.scenes.length !== config.sceneCount) {
    issues.push(`Return exactly ${config.sceneCount} scenes.`);
  }
  if (script.scenes.some((scene, index) => scene.sceneNumber !== index + 1)) {
    issues.push("Scene numbers must be sequential starting at 1.");
  }
  if (config.includeCallToAction && !script.callToAction.trim()) {
    issues.push("A call to action is required by the request.");
  }

  const estimatedSeconds = estimateNarrationDuration(script.narration, wordsPerMinute);
  const minimumSeconds = config.targetDuration * 0.65;
  const maximumSeconds = config.targetDuration * 1.35;
  if (estimatedSeconds < minimumSeconds || estimatedSeconds > maximumSeconds) {
    issues.push(
      `Narration is about ${Math.round(estimatedSeconds)} seconds at ${wordsPerMinute} words per minute; target ${config.targetDuration} seconds (allowed ${Math.round(minimumSeconds)}–${Math.round(maximumSeconds)}).`,
    );
  }

  if (issues.length) throw new ScriptQualityError(issues);
  return {
    wordCount: countWords(script.narration),
    estimatedDurationSeconds: Math.round(estimatedSeconds),
    sceneDurationSeconds: sceneDuration,
  };
}
