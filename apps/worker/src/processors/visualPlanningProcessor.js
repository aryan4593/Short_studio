import { UnrecoverableError } from "bullmq";
import { generateVisualPlan, VisualPlanningError } from "@shorts/ai-core";
import { visualPlanningJobPayloadSchema } from "@shorts/shared/jobs";
import { prisma } from "@shorts/database";
import { createConfiguredLLMProvider } from "../services/llmProvider.js";
import { logger } from "../services/logger.js";

/** Creates the persistent, injectable processor for asynchronous visual planning. */
export function createVisualPlanningProcessor({
  database = prisma,
  providerFactory = createConfiguredLLMProvider,
  log = logger,
} = {}) {
  function isRetryableProviderFailure(error) {
    const status = error?.status;
    const message = String(error?.message ?? "");
    if (/free_tier_requests|requests per day limit exceeded|daily quota/iu.test(message)) {
      return false;
    }
    return (
      status === 429 ||
      status >= 500 ||
      error?.code === "LLM_TIMEOUT" ||
      error?.code === "LLM_UNAVAILABLE"
    );
  }

  return async function processVisualPlan(job) {
    const payload = visualPlanningJobPayloadSchema.parse(job.data);
    const storedJob = await database.generationJob.findFirst({
      where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
    });
    if (!storedJob) throw new Error("Visual planning job record does not exist.");

    const script = await database.generatedScript.findFirst({
      where: {
        id: payload.generatedScriptId,
        userId: payload.userId,
        projectId: payload.projectId,
        status: "APPROVED",
      },
      include: {
        project: { select: { id: true, prompt: true } },
        scenes: { orderBy: { sceneNumber: "asc" } },
      },
    });
    if (!script)
      throw new UnrecoverableError(
        "Approved script could not be found for this visual planning job.",
      );

    const targetScenes = payload.targetSceneId
      ? script.scenes.filter(({ id }) => id === payload.targetSceneId)
      : script.scenes;
    if (targetScenes.length !== (payload.targetSceneId ? 1 : script.scenes.length)) {
      throw new UnrecoverableError("Requested scene does not belong to the approved script.");
    }
    if (!targetScenes.length)
      throw new UnrecoverableError("Approved script has no scenes to plan.");

    const existingRecords = await database.visualComposition.findMany({
      where: { userId: payload.userId, generatedScriptId: script.id },
    });
    const existingByScene = new Map(
      existingRecords.map((record) => [record.scriptSceneId, record]),
    );
    const scenesToGenerate = targetScenes.filter(
      (scene) => existingByScene.get(scene.id)?.status !== "READY",
    );

    if (!scenesToGenerate.length) {
      const sceneIds = targetScenes.map(({ id }) => id);
      await database.generationJob.update({
        where: { id: storedJob.id },
        data: {
          status: "COMPLETED",
          currentStage: "completed",
          progress: 100,
          result: { kind: "visual-planning", scriptId: script.id, sceneIds },
          errorCode: null,
          errorMessage: null,
          finishedAt: new Date(),
        },
      });
      await job.updateProgress(100);
      return { scriptId: script.id, sceneIds, reused: true };
    }

    await database.generationJob.update({
      where: { id: storedJob.id },
      data: {
        status: "ACTIVE",
        currentStage: "visual-planning",
        progress: 10,
        attempts: { increment: 1 },
        startedAt: storedJob.startedAt ?? new Date(),
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    await database.visualComposition.updateMany({
      where: {
        userId: payload.userId,
        generatedScriptId: script.id,
        scriptSceneId: { in: scenesToGenerate.map(({ id }) => id) },
      },
      data: { status: "GENERATING", generationJobId: storedJob.id, generationError: null },
    });
    await job.updateProgress(10);

    const anchorComposition = payload.targetSceneId
      ? (existingByScene.get(payload.targetSceneId)?.composition ??
        existingRecords.find(({ status, composition }) => status === "READY" && composition)
          ?.composition)
      : (existingRecords.find(({ status, composition }) => status === "READY" && composition)
          ?.composition ?? null);
    const visualStyleId =
      storedJob.input?.visualStyleId ?? anchorComposition?.visualStyleId ?? "colorful-educational";
    let continuity = anchorComposition?.visualContinuity;
    const generatedCompositions = [];
    const providerRoutes = [];

    try {
      await job.updateProgress(25);
      for (let index = 0; index < scenesToGenerate.length; index += 1) {
        const scene = scenesToGenerate[index];
        const sceneNumber = script.scenes.findIndex(({ id }) => id === scene.id) + 1;
        const sceneStartedAt = Date.now();
        const sceneIndex = script.scenes.findIndex(({ id }) => id === scene.id);
        const previousScene = script.scenes[sceneIndex - 1];
        const nextScene = script.scenes[sceneIndex + 1];
        const previousComposition = generatedCompositions.find(
          ({ sceneId }) => sceneId === previousScene?.id,
        );
        const previousTemplateId =
          previousComposition?.templateId ??
          (previousScene ? (existingByScene.get(previousScene.id)?.templateId ?? null) : null);
        const nextTemplateId = nextScene
          ? (existingByScene.get(nextScene.id)?.templateId ?? null)
          : null;
        const provider = providerFactory();
        log.info(
          {
            generationJobId: storedJob.id,
            sceneId: scene.id,
            sceneNumber,
            sceneCount: targetScenes.length,
            provider: provider.routeLabel ?? provider.name,
          },
          "Visual scene planning started",
        );
        const plan = await generateVisualPlan({
          provider,
          input: {
            projectTopic: script.originalPrompt ?? script.project.prompt,
            scriptTitle: script.title,
            narration: script.narration,
            scenes: script.scenes.map((scriptScene) => ({
              sceneId: scriptScene.id,
              narration: scriptScene.narration,
              visualDescription: scriptScene.visualDescription,
              mood: scriptScene.mood,
              duration: scriptScene.duration,
            })),
            visualStyleId,
            targetSceneId: scene.id,
            ...(continuity ? { continuity } : {}),
            adjacentTemplateIds: {
              previous: previousTemplateId,
              next: nextTemplateId,
            },
          },
        });
        const composition = plan.compositions[0];
        if (composition.sceneId !== scene.id)
          throw new Error("Planner returned a composition for an unrequested scene.");
        continuity ??= plan.visualContinuity;
        generatedCompositions.push(composition);
        providerRoutes.push(provider.routeLabel ?? provider.name);

        await database.$transaction((transaction) =>
          transaction.visualComposition.upsert({
            where: { scriptSceneId: scene.id },
            create: {
              userId: payload.userId,
              projectId: payload.projectId,
              generatedScriptId: script.id,
              scriptSceneId: scene.id,
              generationJobId: storedJob.id,
              schemaVersion: composition.schemaVersion,
              templateId: composition.templateId,
              status: "READY",
              composition,
              generationError: null,
              generatedAt: new Date(),
            },
            update: {
              generationJobId: storedJob.id,
              schemaVersion: composition.schemaVersion,
              templateId: composition.templateId,
              status: "READY",
              composition,
              generationError: null,
              generatedAt: new Date(),
            },
          }),
        );
        const sceneProgress = 25 + Math.round(((index + 1) / scenesToGenerate.length) * 50);
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: { status: "ACTIVE", currentStage: "visual-planning", progress: sceneProgress },
        });
        await job.updateProgress(sceneProgress);
        log.info(
          {
            generationJobId: storedJob.id,
            sceneId: scene.id,
            sceneNumber,
            sceneCount: targetScenes.length,
            durationMs: Date.now() - sceneStartedAt,
            provider: provider.routeLabel ?? provider.name,
          },
          "Visual scene planning completed",
        );
      }

      const completedSceneIds = targetScenes.map(({ id }) => id);
      await database.$transaction(async (transaction) => {
        await transaction.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: "COMPLETED",
            currentStage: "completed",
            progress: 100,
            result: {
              kind: "visual-planning",
              scriptId: script.id,
              sceneIds: completedSceneIds,
            },
            errorCode: null,
            errorMessage: null,
            finishedAt: new Date(),
          },
        });
      });
      await job.updateProgress(100);
      log.info(
        {
          generationJobId: storedJob.id,
          scriptId: script.id,
          scenes: generatedCompositions.length,
          providerRoutes,
        },
        "Visual planning completed",
      );
      return {
        scriptId: script.id,
        sceneIds: completedSceneIds,
      };
    } catch (error) {
      const retryableProviderFailure = isRetryableProviderFailure(error);
      const providerFailure = typeof error.code === "string" && error.code.startsWith("LLM_");
      const terminalFailure =
        error instanceof VisualPlanningError ||
        error instanceof UnrecoverableError ||
        (providerFailure && !retryableProviderFailure) ||
        error.status === 400 ||
        error.status === 401 ||
        error.status === 403 ||
        job.attemptsMade + 1 >= (job.opts?.attempts ?? 1);
      await database.$transaction(async (transaction) => {
        await transaction.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: terminalFailure ? "FAILED" : "ACTIVE",
            currentStage: "visual-planning",
            errorCode: error.code ?? "VISUAL_PLANNING_FAILED",
            errorMessage: String(error.message).slice(0, 1_000),
            finishedAt: terminalFailure ? new Date() : null,
          },
        });
        await transaction.visualComposition.updateMany({
          where: {
            userId: payload.userId,
            generatedScriptId: script.id,
            generationJobId: storedJob.id,
            status: "GENERATING",
          },
          data: terminalFailure
            ? { status: "FAILED", generationError: String(error.message).slice(0, 1_000) }
            : { status: "GENERATING", generationError: null },
        });
      });
      if (error instanceof VisualPlanningError) throw new UnrecoverableError(error.message);
      if (providerFailure && !retryableProviderFailure) {
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  };
}

export const visualPlanningProcessor = createVisualPlanningProcessor();
