import { z } from "zod";

export const scriptTones = [
  "Educational",
  "Entertaining",
  "Documentary",
  "Storytelling",
  "Motivational",
];
export const scriptStyles = ["Faceless documentary", "Facts", "Explainer", "Story-based"];

export const scriptGenerationConfigSchema = z
  .object({
    targetDuration: z.union([z.literal(30), z.literal(45), z.literal(60)]),
    language: z.string().trim().min(2).max(60),
    category: z.string().trim().min(2).max(80),
    targetAudience: z.string().trim().min(2).max(120),
    tone: z.enum(scriptTones),
    style: z.enum(scriptStyles),
    sceneCount: z.number().int().min(2).max(12),
    includeCallToAction: z.boolean(),
    callToActionPreference: z.string().trim().max(200).optional(),
  })
  .strict();

export const scriptGenerationRequestSchema = z
  .object({
    projectId: z.string().trim().min(1).max(128),
    topic: z.string().trim().min(8).max(2_000),
    config: scriptGenerationConfigSchema,
  })
  .strict();

export const scriptSceneSchema = z
  .object({
    sceneNumber: z.number().int().min(1).max(12),
    duration: z.number().int().min(1).max(60),
    narration: z.string().trim().min(1).max(1_200),
    visualDescription: z.string().trim().min(3).max(500),
    mood: z.string().trim().min(2).max(60),
    transition: z.string().trim().min(2).max(60),
  })
  .strict();

export const generatedScriptSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    hook: z.string().trim().min(5).max(400),
    totalDuration: z.number().int().min(1).max(120),
    language: z.string().trim().min(2).max(60),
    narration: z.string().trim().min(20).max(8_000),
    scenes: z.array(scriptSceneSchema).min(1).max(12),
    callToAction: z.string().trim().max(300),
    description: z.string().trim().min(1).max(2_000),
    hashtags: z
      .array(
        z
          .string()
          .trim()
          .regex(/^#[\p{L}\p{N}_]+$/u),
      )
      .min(1)
      .max(15),
  })
  .strict();

export const editableScriptSchema = generatedScriptSchema;
