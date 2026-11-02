/**
 * Creates a BullMQ processor that dispatches job names to reusable handlers.
 * @param {Record<string, (job: import('bullmq').Job) => Promise<unknown>>} processors
 */
export function createProcessorRegistry(processors) {
  return async function processJob(job) {
    const processor = processors[job.name];
    if (!processor) throw new Error(`No processor is registered for job type: ${job.name}`);
    return processor(job);
  };
}
