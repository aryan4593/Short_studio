import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import IORedis from "ioredis";
import { Queue, Worker } from "bullmq";
import { prisma } from "@shorts/database";
import { defaultContinuity, visualCompositionSchema } from "@shorts/ai-core";
import { createVisualPlanningService } from "../../src/services/visualPlanningService.js";
import { createVisualPlanningProcessor } from "../../../worker/src/processors/visualPlanningProcessor.js";

const integrationEnabled = process.env.RUN_INTEGRATION_TESTS === "1";

function compositionFor(scene, continuity) {
  const title = scene.visualDescription.slice(0, 80);
  return {
    sceneId: scene.sceneId,
    schemaVersion: "1.0",
    duration: scene.duration,
    aspectRatio: "9:16",
    templateId: "TitleReveal",
    templateConfig: { title },
    background: { type: "solid", color: continuity.palette.background },
    elements: [
      {
        id: "title",
        type: "text",
        content: title,
        position: { x: 50, y: 40 },
        dimensions: { width: 86, height: 16 },
        style: {
          color: continuity.palette.foreground,
          fontRole: "heading",
          size: "xl",
          weight: "bold",
          align: "center",
        },
        animation: { type: "fade", durationMs: 450 },
        zIndex: 1,
      },
    ],
    animation: {
      entry: { type: "fade", durationMs: 450 },
      exit: { type: "fade", durationMs: 250 },
    },
    camera: {
      movement: "static",
      start: { x: 50, y: 50, scale: 1 },
      end: { x: 50, y: 50, scale: 1 },
      durationMs: scene.duration * 1_000,
    },
    transition: { type: "cut", durationMs: 0 },
    selectionRationale:
      "This intentional repeated title sequence makes each key idea easy to follow.",
  };
}

test(
  "Phase 3A persists whole-video plans and regenerates one scene independently",
  { skip: !integrationEnabled },
  async () => {
    const queueName = `phase3a-visuals-${randomUUID()}`;
    const queueConnection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
    const workerConnection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
    const queue = new Queue(queueName, {
      connection: queueConnection,
      defaultJobOptions: { attempts: 1 },
    });
    const visualContinuity = defaultContinuity("colorful-educational");
    const worker = new Worker(
      queueName,
      createVisualPlanningProcessor({
        database: prisma,
        providerFactory: () => ({
          name: "mock",
          async generateStructuredOutput({ context }) {
            const scenes = context.targetSceneId
              ? context.scenes.filter(({ sceneId }) => sceneId === context.targetSceneId)
              : context.scenes;
            return {
              visualStyleId: context.visualStyleId,
              visualContinuity,
              compositions: scenes.map((scene) => compositionFor(scene, visualContinuity)),
            };
          },
        }),
        log: { info() {} },
      }),
      { connection: workerConnection },
    );
    const userId = "local_dev_user";
    let projectId;
    let scriptId;
    try {
      await prisma.user.upsert({ where: { id: userId }, update: {}, create: { id: userId } });
      const project = await prisma.project.create({
        data: { userId, title: "Visual planning integration", prompt: "How memory works" },
        select: { id: true },
      });
      projectId = project.id;
      const generationJob = await prisma.generationJob.create({
        data: {
          userId,
          projectId,
          status: "COMPLETED",
          currentStage: "completed",
          progress: 100,
          input: { kind: "integration-fixture" },
          idempotencyKey: randomUUID(),
        },
      });
      const script = await prisma.generatedScript.create({
        data: {
          userId,
          projectId,
          generationJobId: generationJob.id,
          originalPrompt: "How memory works",
          configuration: { targetDuration: 15 },
          title: "Why doorways change your focus",
          hook: "Have you ever forgotten why you walked into a room?",
          totalDuration: 15,
          language: "English",
          narration: "Your brain updates its context as you move through a doorway.",
          callToAction: "Follow for more",
          description: "A short explanation of memory.",
          hashtags: ["#memory"],
          provider: "mock",
          modelName: "test",
          status: "APPROVED",
          scenes: {
            create: [
              {
                sceneNumber: 1,
                duration: 8,
                narration: "Your brain enters a new room.",
                visualDescription: "A person walks through a doorway.",
                mood: "curious",
                transition: "Cut",
              },
              {
                sceneNumber: 2,
                duration: 7,
                narration: "The previous task can fade.",
                visualDescription: "A thought fades as the room changes.",
                mood: "surprising",
                transition: "Fade",
              },
            ],
          },
        },
        include: { scenes: { orderBy: { sceneNumber: "asc" } } },
      });
      scriptId = script.id;
      const service = createVisualPlanningService({ database: prisma, queue });
      const first = await service.generateForScript(userId, scriptId, {
        visualStyleId: "colorful-educational",
        idempotencyKey: randomUUID(),
      });
      await waitFor(async () => {
        const records = await service.listForScript(userId, scriptId);
        return records.length === 2 && records.every(({ status }) => status === "READY")
          ? records
          : null;
      });
      const beforeRegeneration = await service.listForScript(userId, scriptId);
      assert.ok(
        beforeRegeneration.every(
          ({ composition }) => visualCompositionSchema.safeParse(composition).success,
        ),
      );

      const targetSceneId = script.scenes[1].id;
      const second = await service.regenerateScene(userId, scriptId, targetSceneId, {
        idempotencyKey: randomUUID(),
      });
      const afterRegeneration = await waitFor(async () => {
        const records = await service.listForScript(userId, scriptId);
        const regenerated = records.find(({ scriptSceneId }) => scriptSceneId === targetSceneId);
        return regenerated?.status === "READY" && regenerated.generationJobId === second.job.id
          ? records
          : null;
      });
      const sibling = afterRegeneration.find(
        ({ scriptSceneId }) => scriptSceneId === script.scenes[0].id,
      );
      assert.equal(sibling.generationJobId, first.job.id);
      assert.equal(
        afterRegeneration.find(({ scriptSceneId }) => scriptSceneId === targetSceneId)
          .generationJobId,
        second.job.id,
      );
      assert.equal((await service.getForScene(userId, scriptId, targetSceneId)).status, "READY");
      await assert.rejects(
        service.listForScript("another-user", scriptId),
        (error) => error.status === 404,
      );
    } finally {
      await worker.close();
      await queue.obliterate({ force: true }).catch(() => {});
      await Promise.allSettled([queue.close(), workerConnection.quit(), queueConnection.quit()]);
      if (projectId) await prisma.project.deleteMany({ where: { id: projectId, userId } });
      await prisma.$disconnect();
    }
  },
);

async function waitFor(operation) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const result = await operation();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out waiting for the visual planning worker.");
}
