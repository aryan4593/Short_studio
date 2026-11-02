import { editableScriptSchema, scriptGenerationRequestSchema } from "@shorts/ai-core";
import { scriptService } from "../services/scriptService.js";

import { z } from "zod";

const idSchema = z.string().trim().min(1).max(128);
const idempotencyKeySchema = z.string().uuid();

function validate(response, result) {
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

export function createScriptsController({ service }) {
  return {
    generate: async (request, response) => {
      const body = validate(response, scriptGenerationRequestSchema.safeParse(request.body));
      if (!body) return;
      const key = idempotencyKeySchema.safeParse(request.get("Idempotency-Key"));
      if (!key.success) {
        return response.status(400).json({
          error: {
            code: "INVALID_IDEMPOTENCY_KEY",
            message: "Send a UUID in the Idempotency-Key header.",
          },
        });
      }
      const result = await service.generate({
        userId: request.authUserId,
        request: body,
        idempotencyKey: key.data,
      });
      return response.status(result.reused ? 200 : 202).json({
        reused: result.reused,
        job: {
          id: result.job.id,
          status: result.job.status,
          currentStage: result.job.currentStage,
          progress: result.job.progress,
        },
      });
    },
    get: async (request, response) => {
      const id = validate(response, idSchema.safeParse(request.params.id));
      if (!id) return;
      return response.json({ script: await service.getById(request.authUserId, id) });
    },
    listProject: async (request, response) => {
      const projectId = validate(response, idSchema.safeParse(request.params.projectId));
      if (!projectId) return;
      return response.json({
        scripts: await service.listForProject(request.authUserId, projectId),
      });
    },
    update: async (request, response) => {
      const id = validate(response, idSchema.safeParse(request.params.id));
      if (!id) return;
      const patch = validate(
        response,
        editableScriptSchema.partial().strict().safeParse(request.body),
      );
      if (!patch) return;
      return response.json({ script: await service.update(request.authUserId, id, patch) });
    },
    regenerate: async (request, response) => {
      const id = validate(response, idSchema.safeParse(request.params.id));
      if (!id) return;
      const key = idempotencyKeySchema.safeParse(request.get("Idempotency-Key"));
      if (!key.success) {
        return response.status(400).json({
          error: {
            code: "INVALID_IDEMPOTENCY_KEY",
            message: "Send a UUID in the Idempotency-Key header.",
          },
        });
      }
      const result = await service.regenerate(request.authUserId, id, key.data);
      return response.status(result.reused ? 200 : 202).json({
        reused: result.reused,
        job: {
          id: result.job.id,
          status: result.job.status,
          currentStage: result.job.currentStage,
          progress: result.job.progress,
        },
      });
    },
    approve: async (request, response) => {
      const id = validate(response, idSchema.safeParse(request.params.id));
      if (!id) return;
      return response.json({ script: await service.approve(request.authUserId, id) });
    },
  };
}

export const scriptsController = createScriptsController({ service: scriptService });
