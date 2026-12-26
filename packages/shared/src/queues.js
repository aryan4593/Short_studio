export const GENERATION_QUEUE_NAME = "generation";
export const GENERATION_CREATE_JOB = "generation.create";
export const SCRIPT_GENERATE_JOB = "scripts.generate";
export const VISUAL_PLAN_JOB = "visuals.plan";
export const MEDIA_PREPARE_JOB = "media.prepare";
export const VIDEO_RENDER_JOB = "video.render";
export const SHORT_GENERATE_JOB = "shorts.generate";

export const GENERATION_JOB_DEFAULTS = {
  attempts: 4,
  backoff: { type: "exponential", delay: 2_000 },
  removeOnComplete: { age: 86_400, count: 1_000 },
  removeOnFail: { age: 604_800 },
};
