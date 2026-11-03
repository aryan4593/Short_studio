import { z } from "zod";
import { generatedScriptSchema, scriptGenerationRequestSchema } from "./schemas.js";
import { buildScriptSystemPrompt, buildScriptUserPrompt } from "./prompts.js";
import { optimizeScriptPrompt } from "./promptOptimizer.js";
import { ScriptQualityError, validateScriptQuality } from "./scriptQuality.js";

export class ScriptGenerationError extends Error {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ScriptGenerationError";
    this.code = "SCRIPT_GENERATION_INVALID";
  }
}

function responseIssues(error) {
  if (error?.name === "LLMResponseError")
    return ["Return valid JSON with every required script field."];
  if (error instanceof ScriptQualityError) return error.issues;
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`);
  }
  return null;
}

function normalizeGeneratedOutput(raw, config) {
  if (!raw || typeof raw !== "object") return raw;
  const output = { ...raw };
  // Some providers omit low-salience metadata fields even when they are in the
  // JSON contract. Fill those fields deterministically before strict validation.
  if (typeof output.callToAction !== "string") {
    output.callToAction = config.includeCallToAction
      ? config.callToActionPreference?.trim() || "Follow for more videos like this."
      : "";
  }
  if (typeof output.description !== "string" || !output.description.trim()) {
    const summary = typeof output.hook === "string" ? output.hook : output.title;
    if (typeof summary === "string" && summary.trim()) output.description = summary.trim();
  }
  if (!Array.isArray(output.hashtags) || output.hashtags.length === 0) {
    const topic = typeof output.title === "string" ? output.title : "Shorts";
    const terms = topic
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/gu, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((term) => term.length > 1)
      .slice(0, 5);
    output.hashtags = [...new Set(["Shorts", ...terms].map((term) => `#${term}`))];
  }
  if (Array.isArray(output.hashtags)) {
    output.hashtags = [
      ...new Set(
        output.hashtags
          .map((value) =>
            String(value)
              .trim()
              .replace(/^#+/u, "")
              .replace(/\s+/gu, "_")
              .replace(/[^\p{L}\p{N}_]/gu, ""),
          )
          .filter(Boolean)
          .map((value) => `#${value}`),
      ),
    ];
  }
  if (Array.isArray(output.scenes) && output.scenes.length === config.sceneCount) {
    const baseDuration = Math.floor(config.targetDuration / config.sceneCount);
    const extraSeconds = config.targetDuration % config.sceneCount;
    output.scenes = output.scenes.map((scene, index) =>
      scene && typeof scene === "object"
        ? {
            ...scene,
            sceneNumber: index + 1,
            duration: baseDuration + (index < extraSeconds ? 1 : 0),
          }
        : scene,
    );
  }
  return output;
}

/** Generates and validates structured narration, allowing exactly one correction pass. */
export async function generateScript({ provider, request, wordsPerMinute = 145 }) {
  const input = scriptGenerationRequestSchema.parse(request);
  const optimizedPrompt = optimizeScriptPrompt(input, wordsPerMinute);
  const systemPrompt = buildScriptSystemPrompt();
  const jsonSchema = z.toJSONSchema(generatedScriptSchema);
  let correction = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let raw;
    try {
      raw = await provider.generateStructuredOutput({
        systemPrompt,
        userPrompt: buildScriptUserPrompt(input, wordsPerMinute, correction, optimizedPrompt),
        jsonSchema,
        context: { ...input, wordsPerMinute },
      });
      raw = normalizeGeneratedOutput(raw, input.config);
      const script = generatedScriptSchema.parse(raw);
      const quality = validateScriptQuality(script, input.config, wordsPerMinute);
      return { script, quality };
    } catch (error) {
      const issues = responseIssues(error);
      if (!issues) throw error;
      if (attempt === 1) {
        throw new ScriptGenerationError(
          `The script remained invalid after one correction attempt: ${issues.join(" ")}`,
          { cause: error },
        );
      }
      correction = { issues, raw: JSON.stringify(raw ?? error.raw ?? { error: error.message }) };
    }
  }

  throw new ScriptGenerationError("Script generation did not return a valid result.");
}
