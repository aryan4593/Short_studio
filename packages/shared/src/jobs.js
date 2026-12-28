import { z } from "zod";

/** Queue payload shared by the API producer and worker consumer. */
export const infrastructureJobPayloadSchema = z.object({
  generationJobId: z.string().min(1),
  userId: z.string().min(1),
  projectId: z.string().min(1),
});

/** A single durable job owns the script (when new), media and reserved video. */
export const shortGenerationJobPayloadSchema = infrastructureJobPayloadSchema.strict();

export const scriptGenerationJobPayloadSchema = z
  .object({
    generationJobId: z.string().min(1),
    userId: z.string().min(1),
    projectId: z.string().min(1),
  })
  .strict();

export const visualPlanningJobPayloadSchema = z
  .object({
    generationJobId: z.string().min(1),
    userId: z.string().min(1),
    projectId: z.string().min(1),
    generatedScriptId: z.string().min(1),
    targetSceneId: z.string().min(1).optional(),
  })
  .strict();

export const mediaPrepareOptionsSchema = z
  .object({
    visualMode: z
      .enum(["auto", "storyboard", "ai-animation", "script-driven", "template"])
      .default("auto"),
    mediaPreference: z.enum(["video-or-image", "image-only"]).default("video-or-image"),
    generateImages: z.boolean().default(true),
    generateAudio: z.boolean().default(true),
    generateSubtitles: z.boolean().default(true),
    voice: z.string().trim().min(1).max(80).optional(),
    stockQuery: z.string().trim().min(3).max(100).optional(),
    force: z.boolean().default(false),
  })
  .strict();

export const mediaPrepareJobPayloadSchema = z
  .object({
    generationJobId: z.string().min(1),
    userId: z.string().min(1),
    projectId: z.string().min(1),
    generatedScriptId: z.string().min(1),
    targetSceneId: z.string().min(1).optional(),
    options: mediaPrepareOptionsSchema.default({}),
  })
  .strict()
  .refine(
    ({ targetSceneId, options }) =>
      !options.stockQuery ||
      (targetSceneId && options.visualMode === "storyboard" && options.generateImages),
    {
      path: ["options", "stockQuery"],
      message: "A stock query requires a single storyboard scene.",
    },
  );

export const videoRenderOptionsSchema = z
  .object({
    renderMode: z.enum(["auto", "cinematic", "template"]).default("auto"),
    width: z.number().int().min(360).max(2160).default(1080),
    height: z.number().int().min(640).max(3840).default(1920),
    fps: z.number().int().min(15).max(60).default(30),
    burnSubtitles: z.boolean().default(true),
    includeAudio: z.boolean().default(true),
    preset: z
      .enum(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium"])
      .default("veryfast"),
    crf: z.number().int().min(14).max(32).default(23),
  })
  .strict();

export const videoRenderJobPayloadSchema = z
  .object({
    generationJobId: z.string().min(1),
    userId: z.string().min(1),
    projectId: z.string().min(1),
    generatedScriptId: z.string().min(1),
    videoId: z.string().min(1),
    options: videoRenderOptionsSchema.default({}),
  })
  .strict();
