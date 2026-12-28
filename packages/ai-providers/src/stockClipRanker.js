import { isAbsolute } from "node:path";

const THUMBNAIL_HOSTS = new Set([
  "api.openverse.org",
  "cdn.pixabay.com",
  "images.pexels.com",
  "upload.wikimedia.org",
]);
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_THUMBNAILS = 3;
const MAX_THUMBNAIL_BYTES = 1_048_576;
let localScorer;

async function loadClipScorer() {
  const directory = process.env.STOCK_CLIP_MODEL_DIRECTORY?.trim();
  if (!directory || !isAbsolute(directory)) return null;
  const { AutoTokenizer, AutoProcessor, CLIPModel, RawImage } =
    await import("@huggingface/transformers");
  const localOnly = { local_files_only: true };
  const [tokenizer, processor, model] = await Promise.all([
    AutoTokenizer.from_pretrained(directory, localOnly),
    AutoProcessor.from_pretrained(directory, localOnly),
    CLIPModel.from_pretrained(directory, { ...localOnly, device: "cpu", dtype: "q8" }),
  ]);
  return async (query, images) => {
    const text = tokenizer(`A photograph of ${query}`, { truncation: true, padding: true });
    const visual = await processor(await Promise.all(images.map((image) => RawImage.read(image))));
    const output = await model({ ...text, ...visual });
    return Array.from(output.logits_per_image.data);
  };
}

function getLocalScorer() {
  // Keep unavailable optional dependencies from causing retries on every scene.
  localScorer ??= loadClipScorer().catch(() => null);
  return localScorer;
}

function safeThumbnailUrl(value) {
  if (typeof value !== "string" || value.length > 2_048) return null;
  const url = URL.parse(value);
  if (
    url?.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !THUMBNAIL_HOSTS.has(url.hostname)
  )
    return null;
  if (url.hostname === "upload.wikimedia.org" && !url.pathname.includes("/thumb/")) return null;
  if (
    url.hostname === "api.openverse.org" &&
    !/^\/v1\/images\/[\w-]+\/thumb\/$/u.test(url.pathname)
  )
    return null;
  return url;
}

async function getThumbnail(url, fetchFn) {
  const response = await fetchFn(url.toString(), {
    redirect: "error",
    signal: AbortSignal.timeout(2_500),
  });
  const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (
    !response.ok ||
    !response.body ||
    !IMAGE_TYPES.has(mimeType) ||
    Number(response.headers.get("content-length")) > MAX_THUMBNAIL_BYTES
  ) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_THUMBNAIL_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return bytes ? new Blob(chunks, { type: mimeType }) : null;
}

/**
 * Compare already vetted, metadata-ranked candidates using a locally installed CLIP model.
 * Preserve the deterministic ranking on optional model or thumbnail failures.
 */
export async function rerankStockThumbnails(
  entries,
  { query, fetchFn, loadScorer = getLocalScorer },
) {
  const preview = entries.slice(0, MAX_THUMBNAILS).flatMap((entry, index) => {
    const url = safeThumbnailUrl(entry.thumbnail);
    return url ? [{ entry, index, url }] : [];
  });
  if (preview.length < 2) return entries;
  try {
    const scorer = await loadScorer();
    if (!scorer) return entries;
    const loaded = await Promise.all(
      preview.map(async (item) => ({
        ...item,
        image: await getThumbnail(item.url, fetchFn).catch(() => null),
      })),
    );
    const available = loaded.filter(({ image }) => image);
    if (available.length < 2) return entries;
    const scores = await scorer(
      query,
      available.map(({ image }) => image),
    );
    if (scores?.length !== available.length || scores.some((score) => !Number.isFinite(score)))
      return entries;
    const reordered = [...entries];
    const best = available
      .map((item, index) => ({ ...item, score: scores[index] }))
      .sort((a, b) => b.score - a.score);
    available.forEach(({ index }, rank) => {
      reordered[index] = best[rank].entry;
    });
    return reordered;
  } catch {
    return entries;
  }
}
