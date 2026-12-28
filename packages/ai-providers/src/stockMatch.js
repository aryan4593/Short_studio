const QUERY_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "in",
  "on",
  "at",
  "of",
  "with",
  "for",
  "from",
  "to",
  "shot",
  "view",
  "wide",
  "closeup",
  "close",
  "cinematic",
  "footage",
  "film",
  "video",
]);

function normalize(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/gu, "")
    .replace(/\bmount\b/gu, "mt")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function containsTerm(metadata, term) {
  // Match complete terms, allowing a simple plural on the end of a phrase.
  const variant = term.length > 3 && term.endsWith("s") ? term.slice(0, -1) : `${term}s`;
  return metadata.includes(` ${term} `) || metadata.includes(` ${variant} `);
}

export function plannedStockQueries(query, requiredTerms) {
  const focusedQuery = query.trim();
  const essentials = requiredTerms.join(" ").trim();
  const queries = [focusedQuery];
  // Keep the essential subject in each query. Providers use different search syntax.
  if (essentials && normalize(essentials) !== normalize(focusedQuery)) queries.push(essentials);
  return queries.map((value) => value.slice(0, 100));
}

/**
 * Rank an intentionally small shortlist without downloading irrelevant files.
 * Metadata indicates relevance. It cannot verify what the image depicts.
 */
export async function rankPlannedStockCandidates(
  candidates,
  { query, requiredTerms, excluded, aspectRatio, minDurationSec, describe, fetchFn },
) {
  const required = requiredTerms.map(normalize).filter(Boolean);
  const keywords = [...new Set(normalize(query).split(" "))].filter(
    (word) => word && !QUERY_STOP_WORDS.has(word),
  );
  const ranked = candidates
    .flatMap((candidate) => {
      const details = describe(candidate);
      if (
        !details?.id ||
        excluded.has(details.id) ||
        excluded.has(details.id.replace(/^video:/, ""))
      ) {
        return [];
      }
      const metadata = ` ${normalize(details.text)} `;
      const title = ` ${normalize(details.title)} `;
      if (!required.every((term) => containsTerm(metadata, term))) return [];
      const matches = keywords.filter((word) => containsTerm(metadata, word)).length;
      if (!keywords.length || matches < Math.max(1, Math.ceil(keywords.length / 2))) return [];
      if (minDurationSec !== undefined && !(Number(details.duration) >= minDurationSec)) return [];
      const { width = 0, height = 0 } = details;
      const portrait = height >= width;
      const orientation = width > 0 && height > 0 && portrait === (aspectRatio === "9:16");
      const titleMatches = keywords.filter((word) => containsTerm(title, word)).length;
      const score =
        matches * 10 +
        titleMatches * 2 +
        (details.isPhotograph ? 2 : 0) +
        (orientation ? 2 : 0) +
        Math.min(width, height, 1080) / 1080;
      return [{ candidate, score, thumbnail: details.thumbnail }];
    })
    .sort((a, b) => b.score - a.score);
  const shortlist = await rerankStockThumbnails(ranked, { query, fetchFn });
  return shortlist.map(({ candidate }) => candidate);
}
import { rerankStockThumbnails } from "./stockClipRanker.js";
