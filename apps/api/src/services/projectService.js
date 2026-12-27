import { prisma } from "@shorts/database";
import { GENERATION_CREATE_JOB } from "@shorts/shared/queues";
import { generationQueue } from "./generationQueue.js";
import { logger } from "../utils/logger.js";
import { HttpError } from "../utils/httpError.js";

const projectListSelection = {
  id: true,
  title: true,
  prompt: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  generatedScripts: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, title: true, totalDuration: true, status: true },
  },
  videos: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, status: true, generatedScriptId: true, generationJobId: true },
  },
  generationJobs: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      id: true,
      status: true,
      currentStage: true,
      progress: true,
      errorMessage: true,
      result: true,
      createdAt: true,
      updatedAt: true,
      finishedAt: true,
    },
  },
};

export function listProjects(userId) {
  return prisma.project.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: {
      ...projectListSelection,
      generatedScripts: { ...projectListSelection.generatedScripts, where: { userId } },
      videos: { ...projectListSelection.videos, where: { userId } },
      generationJobs: { ...projectListSelection.generationJobs, where: { userId } },
    },
  });
}

function sameRequest(existingJob, prompt, title) {
  return existingJob.input?.prompt === prompt && existingJob.input?.title === title;
}

async function enqueueGenerationJob(job, userId) {
  const payload = { generationJobId: job.id, userId, projectId: job.projectId };
  await generationQueue.add(GENERATION_CREATE_JOB, payload, { jobId: job.id });
}

async function markEnqueueFailure(jobId) {
  await prisma.generationJob.update({
    where: { id: jobId },
    data: {
      status: "FAILED",
      currentStage: "queue",
      errorCode: "QUEUE_UNAVAILABLE",
      errorMessage: "The background job could not be queued. Try again with a new submission.",
      finishedAt: new Date(),
    },
  });
}

export async function createProjectAndJob({ userId, title, prompt, idempotencyKey }) {
  const existingJob = await prisma.generationJob.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    include: { project: true },
  });

  if (existingJob) {
    if (!sameRequest(existingJob, prompt, title)) {
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This idempotency key was used for a different request.",
      );
    }

    if (existingJob.status === "QUEUED") {
      try {
        await enqueueGenerationJob(existingJob, userId);
      } catch (error) {
        logger.error(
          { err: error, generationJobId: existingJob.id },
          "Could not enqueue existing generation job",
        );
        await markEnqueueFailure(existingJob.id);
        throw new HttpError(
          503,
          "QUEUE_UNAVAILABLE",
          "The background queue is unavailable. Try again shortly.",
        );
      }
    }

    return { project: existingJob.project, job: existingJob, reused: true };
  }

  let created;
  try {
    created = await prisma.$transaction(async (transaction) => {
      await transaction.user.upsert({ where: { id: userId }, update: {}, create: { id: userId } });
      const project = await transaction.project.create({
        data: { userId, title, prompt },
      });
      const job = await transaction.generationJob.create({
        data: {
          userId,
          projectId: project.id,
          status: "QUEUED",
          currentStage: "infrastructure-check",
          progress: 0,
          input: { kind: "infrastructure-check", prompt, title },
          idempotencyKey,
        },
      });
      return { project, job };
    });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    const racedJob = await prisma.generationJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      include: { project: true },
    });
    if (!racedJob) throw error;
    if (!sameRequest(racedJob, prompt, title)) {
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This idempotency key was used for a different request.",
      );
    }
    created = { project: racedJob.project, job: racedJob };
  }

  try {
    await enqueueGenerationJob(created.job, userId);
  } catch (error) {
    logger.error(
      { err: error, generationJobId: created.job.id },
      "Could not enqueue generation job",
    );
    await markEnqueueFailure(created.job.id);
    throw new HttpError(
      503,
      "QUEUE_UNAVAILABLE",
      "The project was saved, but its background job could not be queued.",
    );
  }

  return { ...created, reused: false };
}

export async function getOwnedGenerationJob(userId, generationJobId) {
  return prisma.generationJob.findFirst({
    where: { id: generationJobId, userId },
    select: {
      id: true,
      status: true,
      currentStage: true,
      progress: true,
      errorCode: true,
      errorMessage: true,
      result: true,
      attempts: true,
      createdAt: true,
      updatedAt: true,
      startedAt: true,
      finishedAt: true,
      project: { select: { id: true, title: true } },
      videos: {
        where: { userId },
        select: { id: true, generatedScriptId: true, status: true, durationMs: true },
      },
      generatedScript: { select: { id: true, title: true, originalPrompt: true } },
    },
  });
}
