import { z } from "zod";

/** Queue payload shared by the API producer and worker consumer. */
export const infrastructureJobPayloadSchema = z.object({
  generationJobId: z.string().min(1),
  userId: z.string().min(1),
  projectId: z.string().min(1),
});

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
