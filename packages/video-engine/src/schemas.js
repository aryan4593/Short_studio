import { z } from "zod";

export const videoProbeSchema = z
  .object({
    durationMs: z.number().int().min(1),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    frameRate: z.number().positive(),
    hasVideo: z.boolean(),
    hasAudio: z.boolean(),
    videoCodec: z.string().min(1),
    audioCodec: z.string().nullable(),
    fileSizeBytes: z.number().int().min(1),
  })
  .strict();

export const videoQualityReportSchema = z
  .object({
    ok: z.boolean(),
    issues: z.array(z.string()),
    probe: videoProbeSchema,
  })
  .strict();
