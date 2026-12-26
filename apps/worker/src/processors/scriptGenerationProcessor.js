import { UnrecoverableError } from "bullmq";
import {
  generateScript,
  scriptGenerationRequestSchema,
  ScriptGenerationError,
} from "@shorts/ai-core";
import { scriptGenerationJobPayloadSchema } from "@shorts/shared/jobs";
import { prisma } from "@shorts/database";
import { workerConfig } from "../config/env.js";
import { createConfiguredLLMProvider } from "../services/llmProvider.js";
import { logger } from "../services/logger.js";

/** Creates an injectable processor for persisted script jobs. */
export function createScriptGenerationProcessor({
  database = prisma,
  providerFactory = createConfiguredLLMProvider,
  wordsPerMinute = workerConfig.scriptWordsPerMinute,
  log = logger,
} = {}) {
  return async function processScriptGeneration(job) {
    const payload = scriptGenerationJobPayloadSchema.parse(job.data);
    const storedJob = await database.generationJob.findFirst({
      where: { id: payload.generationJobId, userId: payload.userId, projectId: payload.projectId },
    });
    if (!storedJob) throw new Error("Generation job record does not exist.");
    const direct = storedJob.input?.kind === "short-generation";

    const completedScript = await database.generatedScript.findUnique({
      where: { generationJobId: storedJob.id },
      select: { id: true },
    });
    if (completedScript) {
      if (direct) return { scriptId: completedScript.id };
      await database.generationJob.update({
        where: { id: storedJob.id },
        data: {
          status: "COMPLETED",
          currentStage: "completed",
          progress: 100,
          result: { kind: "script-generation", scriptId: completedScript.id },
          finishedAt: new Date(),
        },
      });
      return { scriptId: completedScript.id };
    }

    const request = scriptGenerationRequestSchema.parse({
      projectId: payload.projectId,
      topic: storedJob.input?.topic,
      config: storedJob.input?.config,
    });
    await database.generationJob.update({
      where: { id: storedJob.id },
      data: {
        status: "ACTIVE",
        currentStage: "script-generation",
        progress: direct ? 4 : 10,
        attempts: { increment: 1 },
        startedAt: storedJob.startedAt ?? new Date(),
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    await job.updateProgress(direct ? 4 : 10);

    const provider = providerFactory();
    if (!direct) await job.updateProgress(25);
    let generated;
    try {
      generated = await generateScript({ provider, request, wordsPerMinute });
    } catch (error) {
      if (error instanceof ScriptGenerationError) {
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: "FAILED",
            currentStage: "script-validation",
            errorCode: error.code,
            errorMessage: error.message.slice(0, 1_000),
            finishedAt: new Date(),
          },
        });
        throw new UnrecoverableError(error.message);
      }
      if (typeof error.code === "string" && error.code.startsWith("LLM_")) {
        await database.generationJob.update({
          where: { id: storedJob.id },
          data: {
            status: "FAILED",
            currentStage: "script-generation",
            errorCode: error.code,
            errorMessage: String(error.message).slice(0, 1_000),
            finishedAt: new Date(),
          },
        });
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }

    if (!direct) await job.updateProgress(75);
    const { script } = generated;
    const persisted = await database.$transaction(async (transaction) => {
      const created = await transaction.generatedScript.create({
        data: {
          userId: payload.userId,
          projectId: payload.projectId,
          generationJobId: storedJob.id,
          originalPrompt: request.topic,
          configuration: request.config,
          title: script.title,
          hook: script.hook,
          totalDuration: script.totalDuration,
          language: script.language,
          narration: script.narration,
          callToAction: script.callToAction,
          description: script.description,
          hashtags: script.hashtags,
          provider: provider.name,
          modelName:
            provider.model ??
            (provider.name === "mock" ? "deterministic-test-provider" : "configured"),
          scenes: { create: script.scenes.map((scene) => ({ ...scene })) },
        },
        select: { id: true },
      });
      await transaction.generationJob.update({
        where: { id: storedJob.id },
        data: direct
          ? {
              currentStage: "media-prepare",
              progress: 10,
              result: { kind: "short-generation", scriptId: created.id },
            }
          : {
              status: "COMPLETED",
              currentStage: "completed",
              progress: 100,
              result: { kind: "script-generation", scriptId: created.id },
              errorCode: null,
              errorMessage: null,
              finishedAt: new Date(),
            },
      });
      return created;
    });
    if (!direct) await job.updateProgress(100);
    log.info(
      {
        generationJobId: storedJob.id,
        scriptId: persisted.id,
        provider: provider.name,
        model: provider.model,
        providerRoute: provider.routeLabel ?? provider.name,
      },
      "Script generation completed",
    );
    return { scriptId: persisted.id };
  };
}

export const scriptGenerationProcessor = createScriptGenerationProcessor();
