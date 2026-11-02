import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import express from "express";
import IORedis from "ioredis";
import { Queue, Worker } from "bullmq";
import { prisma } from "@shorts/database";
import { MockLLMProvider } from "@shorts/ai-providers";
import { createRequireUser } from "../../src/middleware/requireUser.js";
import { createScriptService } from "../../src/services/scriptService.js";
import { createScriptsController } from "../../src/controllers/scriptsController.js";
import { createScriptGenerationProcessor } from "../../../worker/src/processors/scriptGenerationProcessor.js";

const integrationEnabled = process.env.RUN_INTEGRATION_TESTS === "1";

test(
  "HTTP API → BullMQ → mock LLM worker → PostgreSQL → HTTP script retrieval",
  { skip: !integrationEnabled },
  async () => {
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const queueName = `phase2-integration-${randomUUID()}`;
    const queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    const workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(queueName, {
      connection: queueConnection,
      defaultJobOptions: { attempts: 1 },
    });
    const worker = new Worker(
      queueName,
      createScriptGenerationProcessor({
        database: prisma,
        providerFactory: () => new MockLLMProvider(),
        log: { info() {} },
      }),
      { connection: workerConnection },
    );
    const userId = "local_dev_user";
    let projectId;
    let server;

    try {
      await prisma.user.upsert({ where: { id: userId }, update: {}, create: { id: userId } });
      const project = await prisma.project.create({
        data: {
          userId,
          title: "Phase 2 integration project",
          prompt: "Why Saturn has visible rings",
        },
        select: { id: true },
      });
      projectId = project.id;

      const service = createScriptService({ database: prisma, queue, wordsPerMinute: 145 });
      const scriptsController = createScriptsController({ service });
      const app = express();
      app.use(express.json());
      app.post(
        "/api/scripts/generate",
        createRequireUser({ authMode: "development" }),
        scriptsController.generate,
      );
      app.get(
        "/api/scripts/:id",
        createRequireUser({ authMode: "development" }),
        scriptsController.get,
      );
      app.patch(
        "/api/scripts/:id",
        createRequireUser({ authMode: "development" }),
        scriptsController.update,
      );
      app.post(
        "/api/scripts/:id/approve",
        createRequireUser({ authMode: "development" }),
        scriptsController.approve,
      );
      app.get(
        "/api/generation-jobs/:jobId",
        createRequireUser({ authMode: "development" }),
        async (request, response) => {
          const job = await prisma.generationJob.findFirst({
            where: { id: request.params.jobId, userId: request.authUserId },
          });
          if (!job)
            return response
              .status(404)
              .json({ error: { code: "JOB_NOT_FOUND", message: "Generation job not found." } });
          return response.json({ job });
        },
      );
      server = app.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const submitted = await fetch(`${baseUrl}/api/scripts/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
        body: JSON.stringify({
          projectId,
          topic: "How do Saturn's rings form?",
          config: {
            targetDuration: 30,
            language: "English",
            category: "Science",
            targetAudience: "Curious viewers",
            tone: "Educational",
            style: "Explainer",
            sceneCount: 5,
            includeCallToAction: true,
            callToActionPreference: "Follow for more science",
          },
        }),
      });
      assert.equal(submitted.status, 202);
      const { job } = await submitted.json();

      let completed;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const response = await fetch(`${baseUrl}/api/generation-jobs/${job.id}`);
        assert.equal(response.status, 200);
        const payload = await response.json();
        if (["COMPLETED", "FAILED"].includes(payload.job.status)) {
          completed = payload.job;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      assert.equal(
        completed?.status,
        "COMPLETED",
        completed?.errorMessage ?? "Timed out waiting for script generation.",
      );

      const fetched = await fetch(`${baseUrl}/api/scripts/${completed.result.scriptId}`);
      assert.equal(fetched.status, 200);
      const { script } = await fetched.json();
      assert.equal(script.provider, "mock");
      assert.equal(script.projectId, projectId);
      assert.equal(script.scenes.length, 5);
      assert.equal(
        script.scenes.reduce((sum, scene) => sum + scene.duration, 0),
        30,
      );

      const editableScript = {
        title: script.title,
        hook: script.hook,
        totalDuration: script.totalDuration,
        language: script.language,
        narration: script.narration,
        callToAction: script.callToAction,
        description: script.description,
        hashtags: script.hashtags,
        scenes: script.scenes.map(
          ({ sceneNumber, duration, narration, visualDescription, mood, transition }) => ({
            sceneNumber,
            duration,
            narration,
            visualDescription,
            mood,
            transition,
          }),
        ),
      };
      const saved = await fetch(`${baseUrl}/api/scripts/${script.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editableScript),
      });
      assert.equal(saved.status, 200, JSON.stringify(await saved.json()));
      const approved = await fetch(`${baseUrl}/api/scripts/${script.id}/approve`, {
        method: "POST",
      });
      assert.equal(approved.status, 200);
      assert.equal((await approved.json()).script.status, "APPROVED");
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await worker.close();
      await queue.obliterate({ force: true }).catch(() => {});
      await Promise.allSettled([queue.close(), workerConnection.quit(), queueConnection.quit()]);
      if (projectId) await prisma.project.deleteMany({ where: { id: projectId, userId } });
      await prisma.$disconnect();
    }
  },
);
