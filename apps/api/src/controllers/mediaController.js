import { z } from "zod";
import { mediaPrepareRequestSchema } from "@shorts/ai-core";
import { mediaService } from "../services/mediaService.js";

const idSchema = z.string().trim().min(1).max(128);
const idempotencyKeySchema = z.string().uuid();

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
  return parse(response, idSchema, value);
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

export function createMediaController({ service = mediaService } = {}) {
  return {
    prepare: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      if (!scriptId) return;
      const body = parse(response, mediaPrepareRequestSchema, request.body ?? {});
      if (!body) return;
      const idempotencyKey = getIdempotencyKey(request, response);
      if (!idempotencyKey) return;
      const result = await service.prepareForScript(request.authUserId, scriptId, {
        request: body,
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
      response.json(await service.listForScript(request.authUserId, scriptId));
    },
    getContent: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      const assetId = id(response, request.params.assetId);
      if (!scriptId || !assetId) return;
      const format = request.query?.format === "srt" ? "srt" : "default";
      const { mimeType, buffer } = await service.getAssetContent(
        request.authUserId,
        scriptId,
        assetId,
        { format },
      );
      response.setHeader("Content-Type", mimeType);
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "private, max-age=300");
      response.send(buffer);
    },
  };
}

export const mediaController = createMediaController();
