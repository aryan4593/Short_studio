import { z } from "zod";
import { mediaPrepareOptionsSchema } from "@shorts/shared/jobs";

export const subtitleCueSchema = z
  .object({
    index: z.number().int().min(1),
    sceneId: z.string().trim().min(1).max(128),
    sceneNumber: z.number().int().min(1),
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(1),
    text: z.string().trim().min(1).max(200),
  })
  .strict()
  .refine((cue) => cue.endMs > cue.startMs, {
    message: "Subtitle cue endMs must be greater than startMs.",
  });

export const subtitleTrackSchema = z
  .object({
    totalDurationMs: z.number().int().min(1),
    cueCount: z.number().int().min(0),
    cues: z.array(subtitleCueSchema),
  })
  .strict();

export const mediaPrepareRequestSchema = mediaPrepareOptionsSchema
  .extend({ targetSceneId: z.string().trim().min(1).max(128).optional() })
  .refine(
    ({ targetSceneId, stockQuery, visualMode, generateImages }) =>
      !stockQuery || (targetSceneId && visualMode === "storyboard" && generateImages),
    { path: ["stockQuery"], message: "A stock query requires a single storyboard scene." },
  );
