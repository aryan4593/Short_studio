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
