import { isDeepStrictEqual } from "node:util";
import { prisma } from "@shorts/database";
import {
  scriptGenerationRequestSchema,
  editableScriptSchema,
  validateScriptQuality,
} from "@shorts/ai-core";
import { SCRIPT_GENERATE_JOB } from "@shorts/shared/queues";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";
import { logger } from "../utils/logger.js";

const scriptWithScenes = {
  scenes: { orderBy: { sceneNumber: "asc" } },
};

function inputMatches(job, request) {
  return (
    job.projectId === request.projectId &&
    job.input?.kind === "script-generation" &&
    job.input?.topic === request.topic &&
    isDeepStrictEqual(job.input?.config, request.config)
  );
}

async function enqueue(queue, job, userId) {
  const targetQueue = queue ?? (await import("./generationQueue.js")).generationQueue;
  await targetQueue.add(
    SCRIPT_GENERATE_JOB,
    {
      generationJobId: job.id,
      userId,
      projectId: job.projectId,
    },
    { jobId: job.id },
  );
}

async function enqueueOrFail(database, queue, job, userId) {
  try {
    await enqueue(queue, job, userId);
  } catch (error) {
    logger.error({ err: error, generationJobId: job.id }, "Could not enqueue script generation");
    await database.generationJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        currentStage: "queue",
        errorCode: "QUEUE_UNAVAILABLE",
        errorMessage: "The script request was saved, but the background queue is unavailable.",
        finishedAt: new Date(),
      },
    });
    throw new HttpError(
      503,
      "QUEUE_UNAVAILABLE",
      "The background queue is unavailable. Try again shortly.",
    );
  }
}

function createScriptService({
  database = prisma,
  queue,
  wordsPerMinute = env.SCRIPT_WORDS_PER_MINUTE,
} = {}) {
  async function generate({ userId, request, idempotencyKey }) {
    const parsed = scriptGenerationRequestSchema.parse(request);
    const existing = await database.generationJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      include: { generatedScript: true },
    });
    if (existing) {
      if (!inputMatches(existing, parsed)) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was used for a different script request.",
        );
      }
      if (existing.status === "QUEUED") await enqueueOrFail(database, queue, existing, userId);
      return { job: existing, reused: true };
    }

    const project = await database.project.findFirst({
      where: { id: parsed.projectId, userId },
      select: { id: true },
    });
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");

    let job;
    try {
      job = await database.generationJob.create({
        data: {
          userId,
          projectId: project.id,
          status: "QUEUED",
          currentStage: "script-generation",
          progress: 0,
          input: { kind: "script-generation", topic: parsed.topic, config: parsed.config },
          idempotencyKey,
        },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
      const raced = await database.generationJob.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } },
      });
      if (!raced) throw error;
      if (!inputMatches(raced, parsed)) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was used for a different script request.",
        );
      }
      job = raced;
    }

    await enqueueOrFail(database, queue, job, userId);
    return { job, reused: false };
  }

  async function getById(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      include: { ...scriptWithScenes, project: { select: { id: true, title: true } } },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    return script;
  }

  async function listForProject(userId, projectId) {
    const project = await database.project.findFirst({
      where: { id: projectId, userId },
      select: { id: true },
    });
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
    return database.generatedScript.findMany({
      where: { projectId, userId },
      orderBy: { createdAt: "desc" },
      include: scriptWithScenes,
    });
  }

  async function update(userId, scriptId, patch) {
    const current = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      include: scriptWithScenes,
    });
    if (!current) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (current.status !== "DRAFT")
      throw new HttpError(409, "SCRIPT_LOCKED", "Approved scripts cannot be edited.");

    const currentOutput = {
      title: current.title,
      hook: current.hook,
      totalDuration: current.totalDuration,
      language: current.language,
      narration: current.narration,
      scenes: current.scenes.map(
        ({ sceneNumber, duration, narration, visualDescription, mood, transition }) => ({
          sceneNumber,
          duration,
          narration,
          visualDescription,
          mood,
          transition,
        }),
      ),
      callToAction: current.callToAction,
      description: current.description,
      hashtags: current.hashtags,
    };
    const output = editableScriptSchema.parse({ ...currentOutput, ...patch });
    const config = scriptGenerationRequestSchema.shape.config.parse(current.configuration);
    try {
      validateScriptQuality(output, config, wordsPerMinute);
    } catch (error) {
      if (error.name !== "ScriptQualityError") throw error;
      throw new HttpError(400, "INVALID_SCRIPT", error.message);
    }

    await database.$transaction(async (transaction) => {
      const updated = await transaction.generatedScript.updateMany({
        where: {
          id: scriptId,
          userId,
          status: "DRAFT",
          videos: { none: { status: { in: ["ACTIVE", "QUEUED"] } } },
          generationJob: { status: { notIn: ["ACTIVE", "QUEUED"] } },
        },
        data: {
          title: output.title,
          hook: output.hook,
          totalDuration: output.totalDuration,
          language: output.language,
          narration: output.narration,
          callToAction: output.callToAction,
          description: output.description,
          hashtags: output.hashtags,
        },
      });
      if (!updated.count)
        throw new HttpError(
          409,
          "SCRIPT_LOCKED",
          "This script is approved or a video is still in progress.",
        );
      await transaction.scriptScene.deleteMany({ where: { generatedScriptId: scriptId } });
      await transaction.scriptScene.createMany({
        data: output.scenes.map((scene) => ({ generatedScriptId: scriptId, ...scene })),
      });
    });
    return getById(userId, scriptId);
  }

  async function regenerate(userId, scriptId, idempotencyKey) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: { projectId: true, originalPrompt: true, configuration: true },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    return generate({
      userId,
      request: {
        projectId: script.projectId,
        topic: script.originalPrompt,
        config: script.configuration,
      },
      idempotencyKey,
    });
  }

  async function approve(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: { id: true, status: true },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (script.status === "DRAFT") {
      await database.generatedScript.update({
        where: { id: scriptId },
        data: { status: "APPROVED" },
      });
    }
    return getById(userId, scriptId);
  }

  return { generate, getById, listForProject, update, regenerate, approve };
}

export const scriptService = createScriptService();
export { createScriptService };
