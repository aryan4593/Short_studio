import { randomUUID } from "node:crypto";

const apiBaseUrl = process.env.API_BASE_URL ?? "http://localhost:4000";
const bearerToken = process.env.SMOKE_TEST_BEARER_TOKEN;
const headers = {
  "Content-Type": "application/json",
  "Idempotency-Key": randomUUID(),
  ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
};

async function request(path, options) {
  const response = await fetch(`${apiBaseUrl}${path}`, options);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      `${options.method ?? "GET"} ${path} failed (${response.status}): ${payload?.error?.message ?? "unknown error"}`,
    );
  }
  return payload;
}

const readiness = await request("/api/health/ready", { method: "GET" });
if (readiness.status !== "ready")
  throw new Error("PostgreSQL and Redis must both be ready before running this smoke test.");

const submitted = await request("/api/projects", {
  method: "POST",
  headers,
  body: JSON.stringify({
    title: "Infrastructure smoke check",
    prompt: "Verify the project, database, Redis queue, and worker flow without using AI.",
  }),
});

console.log(`Created project ${submitted.project.id}; tracking job ${submitted.job.id}.`);

for (let attempt = 0; attempt < 30; attempt += 1) {
  const { job } = await request(`/api/generation-jobs/${submitted.job.id}`, {
    method: "GET",
    headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {},
  });

  console.log(
    `Job status: ${job.status} (${job.progress}%, stage: ${job.currentStage ?? "unknown"})`,
  );
  if (job.status === "COMPLETED") {
    if (job.result?.kind !== "infrastructure-check")
      throw new Error("Unexpected worker result kind.");
    console.log(
      "Smoke test passed. The worker persisted completion; no AI generation was performed.",
    );
    process.exit(0);
  }
  if (job.status === "FAILED") throw new Error(job.errorMessage ?? "Background job failed.");
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}

throw new Error("Timed out waiting for the worker to complete the infrastructure check.");
