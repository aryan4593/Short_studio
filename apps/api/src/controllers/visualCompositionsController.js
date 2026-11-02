import { z } from "zod";
import { listVisualStyles, visualTemplateRegistry } from "@shorts/ai-core";
import { visualPlanningService } from "../services/visualPlanningService.js";

const idSchema = z.string().trim().min(1).max(128);
const idempotencyKeySchema = z.string().uuid();
const generationBodySchema = z
  .object({ visualStyleId: z.string().trim().min(1).max(50).default("colorful-educational") })
  .strict();

function parse(response, schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Check the submitted fields.",
      issues: result.error.issues,
    },
  });
  return null;
}

function id(response, value) {
  const parsed = parse(response, idSchema, value);
  if (!parsed) return null;
  return parsed;
}

function getIdempotencyKey(request, response) {
  const parsed = idempotencyKeySchema.safeParse(request.get("Idempotency-Key"));
  if (parsed.success) return parsed.data;
  response.status(400).json({
    error: {
      code: "INVALID_IDEMPOTENCY_KEY",
      message: "Send a UUID in the Idempotency-Key header.",
    },
  });
  return null;
}

export function createVisualCompositionsController({ service = visualPlanningService } = {}) {
  return {
    templates: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      if (!scriptId) return;
      await service.listForScript(request.authUserId, scriptId);
      response.json({
        categories: visualTemplateRegistry.categories(),
        templates: visualTemplateRegistry
          .list()
          .map(({ configurationSchema: _schema, ...template }) => template),
        styles: listVisualStyles(),
      });
    },
    generate: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      if (!scriptId) return;
      const body = parse(response, generationBodySchema, request.body ?? {});
      if (!body) return;
      const idempotencyKey = getIdempotencyKey(request, response);
      if (!idempotencyKey) return;
      const result = await service.generateForScript(request.authUserId, scriptId, {
        ...body,
        idempotencyKey,
      });
      response.status(result.reused ? 200 : 202).json({
        reused: result.reused,
        job: {
          id: result.job.id,
          status: result.job.status,
          currentStage: result.job.currentStage,
          progress: result.job.progress,
        },
      });
    },
    list: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      if (!scriptId) return;
      response.json({ compositions: await service.listForScript(request.authUserId, scriptId) });
    },
    getScene: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      const sceneId = id(response, request.params.sceneId);
      if (!scriptId || !sceneId) return;
      response.json({
        composition: await service.getForScene(request.authUserId, scriptId, sceneId),
      });
    },
    regenerateScene: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      const sceneId = id(response, request.params.sceneId);
      if (!scriptId || !sceneId) return;
      const idempotencyKey = getIdempotencyKey(request, response);
      if (!idempotencyKey) return;
      const result = await service.regenerateScene(request.authUserId, scriptId, sceneId, {
        idempotencyKey,
      });
      response.status(result.reused ? 200 : 202).json({
        reused: result.reused,
        job: {
          id: result.job.id,
          status: result.job.status,
          currentStage: result.job.currentStage,
          progress: result.job.progress,
        },
      });
    },
    validateScene: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      const sceneId = id(response, request.params.sceneId);
      if (!scriptId || !sceneId) return;
      try {
        const composition = await service.validateForScene(
          request.authUserId,
          scriptId,
          sceneId,
          request.body,
        );
        response.json({ valid: true, composition });
      } catch (error) {
        if (error instanceof z.ZodError) {
          return response.status(400).json({
            error: {
              code: "INVALID_COMPOSITION",
              message: "Composition does not match the supported schema.",
              issues: error.issues,
            },
          });
        }
        throw error;
      }
    },
    updateScene: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      const sceneId = id(response, request.params.sceneId);
      if (!scriptId || !sceneId) return;
      try {
        const composition = await service.updateForScene(
          request.authUserId,
          scriptId,
          sceneId,
          request.body,
        );
        response.json({ composition });
      } catch (error) {
        if (error instanceof z.ZodError) {
          return response.status(400).json({
            error: {
              code: "INVALID_COMPOSITION",
              message: "Composition does not match the supported schema.",
              issues: error.issues,
            },
          });
        }
        throw error;
      }
    },
  };
}

export const visualCompositionsController = createVisualCompositionsController();
