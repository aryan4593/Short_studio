import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@shorts/database";
import { MockLLMProvider } from "@shorts/ai-providers";
import { SCRIPT_GENERATE_JOB, SHORT_GENERATE_JOB } from "@shorts/shared/queues";
import { createScriptService } from "../../src/services/scriptService.js";
import { createShortService, shortRequestSchema } from "../../src/services/shortService.js";
import { createScriptGenerationProcessor } from "../../../worker/src/processors/scriptGenerationProcessor.js";
import { createShortGenerationProcessor } from "../../../worker/src/processors/shortGenerationProcessor.js";
import { createVideoRenderProcessor } from "../../../worker/src/processors/videoRenderProcessor.js";

test(
  "direct video reservations, review, ownership, failure and replay",
  {
    skip: process.env.RUN_INTEGRATION_TESTS !== "1",
  },
  async (t) => {
    const userId = randomUUID();
    t.after(async () => {
      await prisma.user.deleteMany({ where: { id: userId } });
      await prisma.$disconnect();
    });
    const jobs = new Map();
    const queue = {
      async add(name, data, { jobId }) {
        assert.equal(jobId, data.generationJobId);
        jobs.set(jobId, { name, data, updateProgress() {} });
      },
    };
    const service = createShortService({ queue });
    const scripts = createScriptService({ queue, wordsPerMinute: 145 });
    const log = { info() {} };
    const writeScript = createScriptGenerationProcessor({
      providerFactory: () => new MockLLMProvider(),
      log,
    });
    const prompt = "How waves form in the ocean";
    const key = randomUUID();
    assert.equal(shortRequestSchema.safeParse({ prompt, duration: 90 }).success, false);
    assert.equal(shortRequestSchema.safeParse({ prompt, scriptId: "unknown" }).success, false);
    const { job } = await service.generate(userId, { prompt }, key);
    const task = jobs.get(job.id);
    assert.equal(task.name, SHORT_GENERATE_JOB);
    assert.equal((await service.generate(userId, { prompt }, key)).job.id, job.id);
    await assert.rejects(service.generate(userId, { prompt: prompt + " today" }, key), {
      status: 409,
    });
    assert.equal(await prisma.project.count({ where: { userId } }), 1);

    let count = 0;
    const renderVideo = createVideoRenderProcessor({
      log,
      storageFactory: () => ({}),
      async renderFn({ options, script }) {
        assert.equal(options.burnSubtitles, true);
        assert.equal(script.status, "DRAFT");
        assert.equal(script.scenes.length, 4);
        count++;
        return {
          storageKey: "test/example.mp4",
          mimeType: "video/mp4",
          sizeBytes: 1200,
          quality: {},
          probe: { durationMs: 30000, width: 1080, height: 1920, frameRate: 30 },
        };
      },
    });
    const processShort = createShortGenerationProcessor({
      writeScript,
      renderVideo,
      async prepareMedia({ data }) {
        assert.equal(data.options.visualMode, "storyboard");
        assert.equal(data.options.generateSubtitles, true);
        const job = await prisma.generationJob.findUnique({ where: { id: data.generationJobId } });
        assert.equal(job.status, "ACTIVE");
        await assert.rejects(
          scripts.update(userId, data.generatedScriptId, { title: "This edit must wait" }),
          { status: 409 },
        );
      },
    });
    const result = await processShort(task);
    assert.deepEqual(await processShort(task), result);
    assert.equal(count, 1);
    assert.equal((await scripts.getById(userId, result.scriptId)).status, "DRAFT");
    await assert.rejects(
      service.generate(randomUUID(), { scriptId: result.scriptId }, randomUUID()),
      { status: 404 },
    );
    await assert.rejects(
      processShort({ ...task, data: { ...task.data, userId: randomUUID() } }),
      /not found/,
    );

    const randomKey = randomUUID();
    const random = await service.generate(userId, { random: true }, randomKey);
    assert.equal(random.job.currentStage, "topic-selection");
    const randomTask = jobs.get(random.job.id);
    assert.equal(randomTask.name, SHORT_GENERATE_JOB);
    const rendered = await processShort(randomTask);
    const generated = await scripts.getById(userId, rendered.scriptId);
    const project = await prisma.project.findUnique({
      where: { id: random.job.projectId, userId },
    });
    assert.ok(project.prompt.includes(project.title.toLowerCase()));
    assert.equal(generated.originalPrompt, project.prompt);
    assert.equal(
      (await service.generate(userId, { random: true }, randomKey)).job.id,
      random.job.id,
    );
    assert.deepEqual(await processShort(randomTask), rendered);
    assert.equal(count, 2);
    await assert.rejects(
      service.generate(userId, { random: true, preferences: "Sci-fi" }, randomKey),
      { status: 409 },
    );

    const guided = await service.generate(
      userId,
      { random: true, preferences: "  Noir  ", reviewFirst: true },
      randomUUID(),
    );
    const guidedTask = jobs.get(guided.job.id);
    assert.equal(guidedTask.name, SCRIPT_GENERATE_JOB);
    const guidedScript = await writeScript(guidedTask);
    const draft = await scripts.getById(userId, guidedScript.scriptId);
    assert.match(draft.originalPrompt, /Noir$/);
    assert.equal(await prisma.video.count({ where: { generatedScriptId: draft.id } }), 0);

    const review = await service.generate(userId, { prompt, reviewFirst: true }, randomUUID());
    const scriptOnly = jobs.get(review.job.id);
    assert.equal(scriptOnly.name, SCRIPT_GENERATE_JOB);
    const { scriptId } = await writeScript(scriptOnly);
    assert.equal(await prisma.video.count({ where: { generatedScriptId: scriptId } }), 0);
    const { job: next } = await service.generate(
      userId,
      { scriptId, captions: false },
      randomUUID(),
    );
    assert.equal(
      (await service.generate(userId, { scriptId, captions: false }, randomUUID())).job.id,
      next.id,
    );
    await assert.rejects(service.generate(userId, { scriptId }, randomUUID()), { status: 409 });
    const fail = createShortGenerationProcessor({
      writeScript() {
        assert.fail("Should reuse the existing draft");
      },
      async prepareMedia({ data }) {
        assert.equal(data.options.generateSubtitles, false);
        throw new Error("Simulated media failure");
      },
    });
    await assert.rejects(fail(jobs.get(next.id)), /Simulated media failure/);
    const failed = await prisma.generationJob.findUnique({
      where: { id: next.id },
      include: { videos: true },
    });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.videos[0].status, "FAILED");
    assert.equal(
      (await scripts.update(userId, scriptId, { title: "Editable after failure" })).title,
      "Editable after failure",
    );
    const { job: qualityReview } = await service.generate(userId, { scriptId }, randomUUID());
    const needsReview = createShortGenerationProcessor({
      async prepareMedia() {
        return { missingShots: [{ sceneNumber: 2, shotIndex: 0 }] };
      },
      async renderVideo() {
        assert.fail("A missing primary shot should stop automatic rendering");
      },
    });
    await assert.rejects(needsReview(jobs.get(qualityReview.id)), {
      code: "VISUAL_REVIEW_REQUIRED",
    });
    const flagged = await prisma.generationJob.findUnique({ where: { id: qualityReview.id } });
    assert.equal(flagged.errorCode, "VISUAL_REVIEW_REQUIRED");
    const down = createShortService({
      queue: {
        async add() {
          throw new Error("Unavailable");
        },
      },
    });
    await assert.rejects(down.generate(userId, { prompt }, randomUUID()), { status: 503 });
    assert.equal(await prisma.video.count({ where: { userId, status: "QUEUED" } }), 0);
  },
);
