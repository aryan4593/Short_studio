import pino from "pino";
import { prisma } from "@shorts/database";
import { infrastructureJobPayloadSchema } from "@shorts/shared/jobs";
import { workerConfig } from "../config/env.js";
import { createProcessorRegistry } from "./registry.js";
import { scriptGenerationProcessor } from "./scriptGenerationProcessor.js";
import { visualPlanningProcessor } from "./visualPlanningProcessor.js";
import { mediaPrepareProcessor } from "./mediaPrepareProcessor.js";
import { videoRenderProcessor } from "./videoRenderProcessor.js";
import { shortGenerationProcessor } from "./shortGenerationProcessor.js";
import { SHORT_GENERATE_JOB } from "@shorts/shared/queues";

const logger = pino({ name: "shorts-worker", level: workerConfig.logLevel });

/** Completes a real queue/database infrastructure check without performing AI work. */
async function infrastructureCheck(job) {
  const payload = infrastructureJobPayloadSchema.parse(job.data);
  const storedJob = await prisma.generationJob.findFirst({
    where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
  });
  if (!storedJob) throw new Error("Generation job record does not exist.");
  if (storedJob.status === "COMPLETED") return storedJob.result;

  await prisma.generationJob.update({
    where: { id: storedJob.id },
    data: {
      status: "ACTIVE",
      currentStage: "infrastructure-check",
      progress: 25,
      attempts: { increment: 1 },
      startedAt: storedJob.startedAt ?? new Date(),
      finishedAt: null,
      errorCode: null,
      errorMessage: null,
    },
  });
  await job.updateProgress(50);

  // This verifies project persistence and records completion; no AI provider is called.
  const project = await prisma.project.findFirst({
    where: { id: payload.projectId, userId: payload.userId },
    select: { id: true, title: true },
  });
  if (!project) throw new Error("Project record does not exist for this job.");

  const result = {
    kind: "infrastructure-check",
    message:
      "The worker processed this queue and persisted its result. No AI generation was performed.",
    projectId: project.id,
    completedAt: new Date().toISOString(),
  };

  await prisma.generationJob.update({
    where: { id: storedJob.id },
    data: {
      status: "COMPLETED",
      currentStage: "completed",
      progress: 100,
      result,
      errorCode: null,
      errorMessage: null,
      finishedAt: new Date(),
    },
  });
  await job.updateProgress(100);
  logger.info(
    { generationJobId: storedJob.id, projectId: project.id },
    "Infrastructure check completed",
  );
  return result;
}

export const generationProcessor = createProcessorRegistry({
  [SHORT_GENERATE_JOB]: shortGenerationProcessor,
  "generation.create": infrastructureCheck,
  "scripts.generate": scriptGenerationProcessor,
  "visuals.plan": visualPlanningProcessor,
  "media.prepare": mediaPrepareProcessor,
  "video.render": videoRenderProcessor,
});
