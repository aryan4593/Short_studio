import { z } from "zod";
import { env } from "../config/env.js";
import { shortRequestSchema, shortService } from "../services/shortService.js";
import { HttpError } from "../utils/httpError.js";

export async function generateShort(request, response) {
  const key = z.string().uuid().safeParse(request.get("Idempotency-Key"));
  if (!key.success)
    throw new HttpError(
      400,
      "INVALID_IDEMPOTENCY_KEY",
      "Send a UUID in the Idempotency-Key header.",
    );
  const parsed = shortRequestSchema.safeParse(request.body);
  if (
    !parsed.success ||
    (parsed.data.prompt ?? parsed.data.preferences ?? "").length > env.MAX_PROJECT_PROMPT_LENGTH
  ) {
    throw new HttpError(400, "INVALID_SHORT", "Check your prompt, duration and video settings.");
  }
  const { job, reused } = await shortService.generate(request.authUserId, parsed.data, key.data);
  response.status(reused ? 200 : 202).json({
    reused,
    job: {
      id: job.id,
      projectId: job.projectId,
      status: job.status,
      currentStage: job.currentStage,
      progress: job.progress,
    },
  });
}
