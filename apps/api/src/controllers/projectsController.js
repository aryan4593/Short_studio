import { z } from "zod";
import { env } from "../config/env.js";
import { HttpError } from "../utils/httpError.js";
import {
  createProjectAndJob,
  getOwnedGenerationJob,
  listProjects,
} from "../services/projectService.js";

const createProjectSchema = z
  .object({
    title: z.string().trim().min(2).max(100).optional(),
    prompt: z.string().trim().min(8).max(env.MAX_PROJECT_PROMPT_LENGTH),
  })
  .strict();

const idempotencyKeySchema = z.string().uuid();

function sendValidationError(response, issues) {
  return response.status(400).json({
    error: { code: "VALIDATION_ERROR", message: "Check the submitted fields.", issues },
  });
}

export async function getProjects(request, response) {
  const projects = await listProjects(request.authUserId);
  response.json({ projects });
}

export async function postProject(request, response) {
  const body = createProjectSchema.safeParse(request.body);
  if (!body.success) return sendValidationError(response, body.error.issues);

  const key = idempotencyKeySchema.safeParse(request.get("Idempotency-Key"));
  if (!key.success) {
    return response.status(400).json({
      error: {
        code: "INVALID_IDEMPOTENCY_KEY",
        message: "Send a UUID in the Idempotency-Key header.",
      },
    });
  }

  const prompt = body.data.prompt;
  const title = body.data.title ?? prompt.split(/\s+/).slice(0, 8).join(" ").slice(0, 80);
  const result = await createProjectAndJob({
    userId: request.authUserId,
    title,
    prompt,
    idempotencyKey: key.data,
  });

  response.status(result.reused ? 200 : 202).json({
    reused: result.reused,
    project: {
      id: result.project.id,
      title: result.project.title,
      prompt: result.project.prompt,
      status: result.project.status,
      createdAt: result.project.createdAt,
    },
    job: {
      id: result.job.id,
      projectId: result.job.projectId,
      status: result.job.status,
      currentStage: result.job.currentStage,
      progress: result.job.progress,
      errorCode: result.job.errorCode,
      errorMessage: result.job.errorMessage,
      result: result.job.result,
      createdAt: result.job.createdAt,
      updatedAt: result.job.updatedAt,
      finishedAt: result.job.finishedAt,
    },
  });
}

export async function getGenerationJob(request, response) {
  const id = z.string().min(1).safeParse(request.params.jobId);
  if (!id.success)
    throw new HttpError(400, "INVALID_JOB_ID", "A valid generation job ID is required.");

  const job = await getOwnedGenerationJob(request.authUserId, id.data);
  if (!job) throw new HttpError(404, "JOB_NOT_FOUND", "Generation job not found.");
  response.json({ job });
}
