import { z } from "zod";
import { videoRenderOptionsSchema } from "@shorts/shared/jobs";
import { videoService } from "../services/videoService.js";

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

export function createVideosController({ service = videoService } = {}) {
  return {
    render: async (request, response) => {
      const scriptId = id(response, request.params.scriptId);
      if (!scriptId) return;
      const body = parse(response, videoRenderOptionsSchema, request.body ?? {});
      if (!body) return;
      const idempotencyKey = getIdempotencyKey(request, response);
      if (!idempotencyKey) return;
      const result = await service.renderForScript(request.authUserId, scriptId, {
        request: body,
        idempotencyKey,
      });
      response.status(result.reused ? 200 : 202).json({
        reused: result.reused,
        video: result.video,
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
      const videoId = id(response, request.params.videoId);
      if (!scriptId || !videoId) return;
      const { mimeType, buffer } = await service.getVideoContent(
        request.authUserId,
        scriptId,
        videoId,
      );
      response.setHeader("Content-Type", mimeType);
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Accept-Ranges", "bytes");
      response.setHeader("Cache-Control", "private, max-age=300");

      const rangeHeader = request.get("Range");
      if (rangeHeader && rangeHeader.startsWith("bytes=")) {
        const [startText, endText] = rangeHeader.replace("bytes=", "").split("-");
        const total = buffer.byteLength;
        const start = startText ? Number(startText) : 0;
        const end = endText ? Math.min(total - 1, Number(endText)) : total - 1;
        if (
          Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 0 &&
          start <= end &&
          end < total
        ) {
          response.status(206);
          response.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
          response.setHeader("Content-Length", String(end - start + 1));
          return response.send(buffer.subarray(start, end + 1));
        }
      }

      response.setHeader("Content-Length", String(buffer.byteLength));
      return response.send(buffer);
    },
  };
}

export const videosController = createVideosController();
