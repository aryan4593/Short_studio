import { prisma } from "@shorts/database";
import { VISUAL_PLAN_JOB } from "@shorts/shared/queues";
import { listVisualStyles, visualCompositionSchema } from "@shorts/ai-core";
import { HttpError } from "../utils/httpError.js";

const styleIds = new Set(listVisualStyles().map(({ id }) => id));

function requestMatches(job, { scriptId, targetSceneId, visualStyleId }) {
  return (
    job.input?.kind === "visual-planning" &&
    job.input?.scriptId === scriptId &&
    (job.input?.targetSceneId ?? null) === (targetSceneId ?? null) &&
    job.input?.visualStyleId === visualStyleId
  );
}

function buildJobInput({ scriptId, targetSceneId, visualStyleId }) {
  return { kind: "visual-planning", scriptId, targetSceneId: targetSceneId ?? null, visualStyleId };
}

function jobMatches(existing, requested) {
  return requestMatches(existing, requested);
}

function validateStoredComposition(record) {
  if (!record?.composition) return record;
  try {
    const composition = visualCompositionSchema.parse(record.composition);
    if (
      composition.sceneId !== record.scriptSceneId ||
      composition.schemaVersion !== record.schemaVersion ||
      composition.templateId !== record.templateId
    ) {
      throw new Error("Stored composition metadata does not match its JSON payload.");
    }
    return { ...record, composition };
  } catch {
    throw new HttpError(
      500,
      "COMPOSITION_DATA_INVALID",
      "A saved visual composition does not match the supported schema.",
    );
  }
}

async function enqueue(queue, job, payload) {
  const targetQueue = queue ?? (await import("./generationQueue.js")).generationQueue;
  await targetQueue.add(VISUAL_PLAN_JOB, payload, {
    jobId: job.id,
    attempts: 6,
    backoff: { type: "exponential", delay: 15_000 },
  });
}

function createVisualPlanningService({ database = prisma, queue } = {}) {
  async function getApprovedScript(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      include: {
        project: { select: { id: true, title: true, prompt: true } },
        scenes: { orderBy: { sceneNumber: "asc" } },
      },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (script.status !== "APPROVED") {
      throw new HttpError(
        409,
        "SCRIPT_NOT_APPROVED",
        "Approve the script before generating visuals.",
      );
    }
    return script;
  }

  async function schedule({ userId, script, targetSceneId, visualStyleId, idempotencyKey }) {
    const input = { scriptId: script.id, targetSceneId, visualStyleId };
    const previous = await database.generationJob.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
    if (previous) {
      if (!jobMatches(previous, input)) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was used for another visual planning request.",
        );
      }
      return { job: previous, reused: true };
    }

    const activeJobs = await database.generationJob.findMany({
      where: { userId, projectId: script.projectId, status: { in: ["QUEUED", "ACTIVE"] } },
      select: { id: true, input: true, status: true, progress: true, currentStage: true },
    });
    const active = activeJobs.find((job) => requestMatches(job, input));
    if (active) return { job: active, reused: true };

    const sceneTargets = targetSceneId
      ? script.scenes.filter((scene) => scene.id === targetSceneId)
      : script.scenes;
    if (sceneTargets.length !== (targetSceneId ? 1 : script.scenes.length)) {
      throw new HttpError(404, "SCENE_NOT_FOUND", "Scene not found for this script.");
    }
    const existingCompositions = await database.visualComposition.findMany({
      where: {
        userId,
        generatedScriptId: script.id,
        scriptSceneId: { in: sceneTargets.map(({ id }) => id) },
      },
    });
    const existingByScene = new Map(
      existingCompositions.map((composition) => [composition.scriptSceneId, composition]),
    );

    let job;
    await database.$transaction(async (transaction) => {
      job = await transaction.generationJob.create({
        data: {
          userId,
          projectId: script.projectId,
          status: "QUEUED",
          currentStage: "visual-planning",
          progress: 0,
          input: buildJobInput(input),
          idempotencyKey,
        },
      });
      await Promise.all(
        sceneTargets.map((scene) =>
          targetSceneId || existingByScene.get(scene.id)?.status !== "READY"
            ? transaction.visualComposition.upsert({
                where: { scriptSceneId: scene.id },
                create: {
                  userId,
                  projectId: script.projectId,
                  generatedScriptId: script.id,
                  scriptSceneId: scene.id,
                  generationJobId: job.id,
                  schemaVersion: "1.0",
                  status: "QUEUED",
                  generationError: null,
                },
                update: {
                  generationJobId: job.id,
                  status: "QUEUED",
                  generationError: null,
                },
              })
            : Promise.resolve(),
        ),
      );
    });

    try {
      await enqueue(queue, job, {
        generationJobId: job.id,
        userId,
        projectId: script.projectId,
        generatedScriptId: script.id,
        ...(targetSceneId ? { targetSceneId } : {}),
      });
    } catch {
      const message = "The visual plan was saved, but the background queue is unavailable.";
      await database.$transaction(async (transaction) => {
        await transaction.generationJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            currentStage: "queue",
            errorCode: "QUEUE_UNAVAILABLE",
            errorMessage: message,
            finishedAt: new Date(),
          },
        });
        await transaction.visualComposition.updateMany({
          where: { generationJobId: job.id },
          data: { status: "FAILED", generationError: message },
        });
      });
      throw new HttpError(
        503,
        "QUEUE_UNAVAILABLE",
        "The background queue is unavailable. Try again shortly.",
      );
    }
    return { job, reused: false };
  }

  async function generateForScript(
    userId,
    scriptId,
    { visualStyleId = "colorful-educational", idempotencyKey },
  ) {
    if (!styleIds.has(visualStyleId))
      throw new HttpError(400, "INVALID_VISUAL_STYLE", "Choose a registered visual style.");
    const script = await getApprovedScript(userId, scriptId);
    if (!script.scenes.length)
      throw new HttpError(409, "SCRIPT_HAS_NO_SCENES", "This script has no scenes to plan.");
    return schedule({ userId, script, visualStyleId, idempotencyKey });
  }

  async function regenerateScene(userId, scriptId, sceneId, { idempotencyKey }) {
    const script = await getApprovedScript(userId, scriptId);
    if (!script.scenes.some(({ id }) => id === sceneId)) {
      throw new HttpError(404, "SCENE_NOT_FOUND", "Scene not found for this script.");
    }
    const existing = await database.visualComposition.findFirst({
      where: { userId, generatedScriptId: scriptId, scriptSceneId: sceneId },
    });
    const visualStyleId = existing?.composition?.visualStyleId ?? "colorful-educational";
    return schedule({ userId, script, targetSceneId: sceneId, visualStyleId, idempotencyKey });
  }

  async function listForScript(userId, scriptId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: { id: true },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    const compositions = await database.visualComposition.findMany({
      where: { userId, generatedScriptId: scriptId },
      include: {
        scriptScene: { select: { id: true, sceneNumber: true, duration: true, narration: true } },
      },
    });
    return compositions
      .sort((a, b) => a.scriptScene.sceneNumber - b.scriptScene.sceneNumber)
      .map(validateStoredComposition);
  }

  async function getForScene(userId, scriptId, sceneId) {
    const record = await database.visualComposition.findFirst({
      where: { userId, generatedScriptId: scriptId, scriptSceneId: sceneId },
      include: {
        generatedScript: { select: { id: true } },
        scriptScene: { select: { id: true, sceneNumber: true, duration: true } },
      },
    });
    if (!record) {
      const ownedScript = await database.generatedScript.findFirst({
        where: { id: scriptId, userId },
        select: { id: true },
      });
      if (!ownedScript) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
      throw new HttpError(404, "COMPOSITION_NOT_FOUND", "Visual composition not found.");
    }
    return validateStoredComposition(record);
  }

  async function authorizeScene(userId, scriptId, sceneId) {
    const script = await database.generatedScript.findFirst({
      where: { id: scriptId, userId },
      select: {
        id: true,
        status: true,
        scenes: { where: { id: sceneId }, select: { id: true, duration: true } },
      },
    });
    if (!script) throw new HttpError(404, "SCRIPT_NOT_FOUND", "Script not found.");
    if (script.status !== "APPROVED")
      throw new HttpError(
        409,
        "SCRIPT_NOT_APPROVED",
        "Approve the script before managing visuals.",
      );
    if (!script.scenes.length)
      throw new HttpError(404, "SCENE_NOT_FOUND", "Scene not found for this script.");
    return script.scenes[0];
  }

  async function validateForScene(userId, scriptId, sceneId, value) {
    const scene = await authorizeScene(userId, scriptId, sceneId);
    const composition = visualCompositionSchema.parse(value);
    if (composition.sceneId !== sceneId || composition.duration !== scene.duration) {
      throw new HttpError(
        400,
        "COMPOSITION_SCENE_MISMATCH",
        "Composition scene ID and duration must match the script scene.",
      );
    }
    return composition;
  }

  async function updateForScene(userId, scriptId, sceneId, value) {
    const composition = await validateForScene(userId, scriptId, sceneId, value);
    const existing = await database.visualComposition.findFirst({
      where: { userId, generatedScriptId: scriptId, scriptSceneId: sceneId },
      select: { id: true },
    });
    if (!existing)
      throw new HttpError(404, "COMPOSITION_NOT_FOUND", "Visual composition not found.");
    return database.visualComposition.update({
      where: { scriptSceneId: sceneId },
      data: {
        composition,
        templateId: composition.templateId,
        schemaVersion: composition.schemaVersion,
        status: "READY",
        generationError: null,
        generatedAt: new Date(),
      },
      include: { scriptScene: { select: { id: true, sceneNumber: true, duration: true } } },
    });
  }

  return {
    generateForScript,
    regenerateScene,
    listForScript,
    getForScene,
    validateForScene,
    updateForScene,
  };
}

export const visualPlanningService = createVisualPlanningService();
export { createVisualPlanningService };
