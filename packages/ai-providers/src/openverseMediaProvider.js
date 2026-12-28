import { MediaProviderError } from "./mediaContract.js";
import { buildPexelsSearchQueries } from "./pexelsMediaProvider.js";
import { plannedStockQueries, rankPlannedStockCandidates } from "./stockMatch.js";

const extensionMimeMap = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const SUPPORTED_RASTER_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const EDITABLE_LICENSES = new Set(["by", "by-sa", "cc0", "pdm"]);
let openverseLimitedUntil = 0;

function plainText(html) {
  return String(html ?? "")
    .replace(/<[^>]*>/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function describeCommonsPage(page) {
  const info = page.imageinfo?.[0];
  const metadata = info?.extmetadata;
  const license = metadata?.LicenseShortName?.value ?? "";
  if (
    !page.pageid ||
    !SUPPORTED_RASTER_MIMES.has(info?.mime) ||
    !/^(?:CC BY(?:-SA)?(?:\s+\d+(?:\.\d+)?\b|$)|CC0\b|Public domain\b|PD(?:\b|-))/iu.test(license)
  )
    return null;
  return {
    id: String(page.pageid),
    title: page.title,
    text: [page.title, plainText(metadata?.ImageDescription?.value), metadata?.Categories?.value]
      .filter(Boolean)
      .join(" "),
    isPhotograph: /\b(?:taken with|photographs of|camera model)\b/iu.test(
      metadata?.Categories?.value ?? "",
    ),
    width: info.thumbwidth ?? info.width,
    height: info.thumbheight ?? info.height,
    thumbnail: info.thumburl,
  };
}

function mimeFromUrl(url, headerType) {
  const cleanHeader =
    typeof headerType === "string" ? headerType.split(";")[0].trim().toLowerCase() : "";
  if (SUPPORTED_RASTER_MIMES.has(cleanHeader)) {
    return cleanHeader;
  }
  const match = /\.([a-zA-Z0-9]+)(?:$|\?)/u.exec(String(url ?? ""));
  const fromExt = extensionMimeMap[match?.[1]?.toLowerCase()];
  return fromExt ?? (cleanHeader.startsWith("image/") ? cleanHeader : "image/jpeg");
}

function rankCandidates(results, excluded, aspectRatio) {
  const fresh = results.filter((item) => item?.id && !excluded.has(String(item.id)));
  const pool = fresh.length ? fresh : results;
  const preferPortrait = aspectRatio === "9:16";

  return [...pool].sort((a, b) => {
    const aPortrait = Number(a.height ?? 0) >= Number(a.width ?? 0);
    const bPortrait = Number(b.height ?? 0) >= Number(b.width ?? 0);
    const aScore =
      (preferPortrait === aPortrait ? 1_000 : 0) + Math.min(Number(a.width ?? 0), 1_600);
    const bScore =
      (preferPortrait === bPortrait ? 1_000 : 0) + Math.min(Number(b.width ?? 0), 1_600);
    return bScore - aScore;
  });
}

/**
 * Keyless open-licensed stock photo adapter backed by the public Openverse API.
 * Requires no API key and pairs with FFmpeg Ken Burns motion for non-templated videos.
 */
export class OpenverseMediaProvider {
  constructor({
    userAgent = "ShortsStudio/1.0 (https://github.com/aryan4593/Short_studio)",
    timeoutMs = 30_000,
    fetchFn = fetch,
  } = {}) {
    this.name = "openverse";
    this.userAgent = userAgent;
    this.timeoutMs = timeoutMs;
    this.fetchFn = fetchFn;
  }

  async #fetchJson(url) {
    let response;
    try {
      response = await this.fetchFn(url, {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MediaProviderError("Openverse media search request failed.", {
        code: cause?.name === "TimeoutError" ? "MEDIA_TIMEOUT" : "MEDIA_UNAVAILABLE",
        cause,
      });
    }

    if (!response.ok) {
      if (response.status === 429) {
        const seconds = Number(response.headers?.get?.("retry-after"));
        openverseLimitedUntil =
          Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000);
      }
      throw new MediaProviderError(`Openverse returned HTTP ${response.status}.`, {
        code: response.status === 429 ? "MEDIA_RATE_LIMITED" : "MEDIA_HTTP_ERROR",
        status: response.status,
      });
    }

    return response.json();
  }

  async #tryDownloadCandidate(candidate) {
    const urls = [candidate?.url, candidate?.thumbnail].filter(Boolean);
    for (const url of urls) {
      try {
        const response = await this.fetchFn(url, {
          headers: { "User-Agent": this.userAgent },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) continue;
        const mimeType = mimeFromUrl(url, response.headers?.get?.("content-type"));
        if (!SUPPORTED_RASTER_MIMES.has(mimeType)) continue;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.byteLength < 100) continue;
        return { bytes, mimeType };
      } catch {
        // try next URL or candidate
      }
    }
    return null;
  }

  async #resolveCommonsImage(queries, excluded, plan) {
    const searches = plan
      ? queries
      : [
          ...new Set([
            ...queries,
            ...queries.flatMap((query) =>
              query
                .split(/\s+/u)
                .filter((word) => word.length > 3)
                .slice(-2),
            ),
          ]),
        ].slice(0, 8);
    for (const query of searches) {
      const url = new URL("https://commons.wikimedia.org/w/api.php");
      const exactFile = plan && /^File:[^|\r\n]+\.(?:jpe?g|png|webp)$/iu.test(query);
      for (const [key, value] of Object.entries({
        action: "query",
        ...(exactFile
          ? { titles: query }
          : {
              generator: "search",
              gsrsearch: `${query} filetype:bitmap`,
              gsrnamespace: "6",
              gsrlimit: "12",
            }),
        prop: "imageinfo",
        iiprop: "url|extmetadata|size|mime",
        iiurlwidth: "1200",
        format: "json",
      }))
        url.searchParams.set(key, value);
      const payload = await this.#fetchJson(url.toString());
      const pages = Object.values(payload.query?.pages ?? {});
      const candidates = plan
        ? await rankPlannedStockCandidates(pages, {
            ...plan,
            excluded,
            describe: describeCommonsPage,
            fetchFn: this.fetchFn,
          })
        : pages;
      for (const page of candidates) {
        const info = page.imageinfo?.[0];
        const license = info?.extmetadata?.LicenseShortName?.value;
        if (
          !info ||
          (exactFile && !describeCommonsPage(page)) ||
          !SUPPORTED_RASTER_MIMES.has(info.mime) ||
          !/^(?:CC(?:[ -]|0\b)|Public domain|PD(?:\b|-))/i.test(license ?? "") ||
          excluded.has(String(page.pageid))
        )
          continue;
        const downloaded = await this.#tryDownloadCandidate({
          url: info.thumburl ?? info.url,
          ...(exactFile && info.thumburl ? { thumbnail: info.url } : {}),
        });
        if (!downloaded) continue;
        const creator = plainText(info.extmetadata?.Artist?.value);
        return {
          provider: "wikimedia-commons",
          providerAssetId: String(page.pageid),
          ...downloaded,
          width: info.thumbwidth ?? info.width,
          height: info.thumbheight ?? info.height,
          license,
          attribution: creator
            ? `${creator} · Wikimedia Commons`
            : `Wikimedia Commons · ${page.title}`,
          isMock: false,
          metadata: {
            isMock: false,
            query,
            title: page.title,
            landingUrl: info.descriptionurl,
            creator: creator || undefined,
            license,
            licenseUrl: info.extmetadata?.LicenseUrl?.value,
          },
        };
      }
    }
    throw new MediaProviderError("No licensed image was found on Wikimedia Commons.", {
      code: "MEDIA_NOT_FOUND",
    });
  }

  async resolveImage({
    description,
    generationRequest,
    aspectRatio = "9:16",
    excludeIds = [],
    fallbackQuery,
    shotQuery,
    requiredTerms = [],
  }) {
    const plan = shotQuery ? { query: shotQuery, requiredTerms, aspectRatio } : null;
    const queries = plan
      ? plannedStockQueries(shotQuery, requiredTerms)
      : buildPexelsSearchQueries(description, generationRequest, fallbackQuery);
    const excluded = new Set((excludeIds ?? []).map(String));
    const aspectFilter = aspectRatio === "9:16" ? "tall" : "wide";

    if (plan && /^File:[^|\r\n]+\.(?:jpe?g|png|webp)$/iu.test(shotQuery))
      return this.#resolveCommonsImage(queries, excluded, plan);

    if (Date.now() < openverseLimitedUntil)
      return this.#resolveCommonsImage(queries, excluded, plan);

    for (const query of queries) {
      const searchUrl = new URL("https://api.openverse.org/v1/images/");
      searchUrl.searchParams.set("q", query);
      if (!plan) searchUrl.searchParams.set("aspect_ratio", aspectFilter);
      if (plan) searchUrl.searchParams.set("license", "by,by-sa,cc0,pdm");
      searchUrl.searchParams.set("extension", "jpg,png,webp");
      searchUrl.searchParams.set("page_size", "12");

      let payload;
      try {
        payload = await this.#fetchJson(searchUrl.toString());
      } catch (error) {
        if (error.code === "MEDIA_RATE_LIMITED")
          return this.#resolveCommonsImage(queries, excluded, plan);
        throw error;
      }
      let results = Array.isArray(payload?.results) ? payload.results : [];

      if (!plan && !results.length) {
        const broadUrl = new URL("https://api.openverse.org/v1/images/");
        broadUrl.searchParams.set("q", query);
        broadUrl.searchParams.set("page_size", "12");
        try {
          payload = await this.#fetchJson(broadUrl.toString());
        } catch (error) {
          if (error.code === "MEDIA_RATE_LIMITED")
            return this.#resolveCommonsImage(queries, excluded, plan);
          throw error;
        }
        results = Array.isArray(payload?.results) ? payload.results : [];
      }

      if (!results.length) continue;

      const ranked = (
        plan
          ? await rankPlannedStockCandidates(results, {
              ...plan,
              excluded,
              fetchFn: this.fetchFn,
              describe: (item) => {
                if (!item.id || !EDITABLE_LICENSES.has(item.license)) return null;
                const tags = Array.isArray(item.tags) ? item.tags.map((tag) => tag.name) : [];
                return {
                  id: String(item.id),
                  title: item.title,
                  text: [item.title, ...tags].filter(Boolean).join(" "),
                  width: item.width,
                  height: item.height,
                  thumbnail: item.thumbnail,
                };
              },
            })
          : rankCandidates(results, excluded, aspectRatio)
      ).slice(0, 5);
      for (const candidate of ranked) {
        const downloaded = await this.#tryDownloadCandidate(candidate);
        if (!downloaded) continue;

        const licenseLabel =
          candidate.license === "pdm"
            ? "Public Domain Mark"
            : candidate.license
              ? `CC ${String(candidate.license).toUpperCase()}${candidate.license_version ? ` ${candidate.license_version}` : ""}`
              : "Openverse License";

        return {
          provider: this.name,
          providerAssetId: String(candidate.id),
          mimeType: downloaded.mimeType,
          bytes: downloaded.bytes,
          width: candidate.width ?? undefined,
          height: candidate.height ?? undefined,
          license: licenseLabel,
          attribution: candidate.creator
            ? `Photo by ${candidate.creator} (Openverse)`
            : "Openverse",
          isMock: false,
          metadata: {
            isMock: false,
            query,
            title: candidate.title,
            landingUrl: candidate.foreign_landing_url,
            creator: candidate.creator,
            license: licenseLabel,
            licenseUrl: candidate.license_url,
          },
        };
      }
    }

    return this.#resolveCommonsImage(queries, excluded, plan);
  }

  async healthCheck() {
    const response = await this.fetchFn(
      "https://api.openverse.org/v1/images/?q=nature&page_size=1",
      {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(Math.min(this.timeoutMs, 10_000)),
      },
    );
    if (!response.ok) {
      throw new MediaProviderError(`Openverse health check returned HTTP ${response.status}.`, {
        code: "MEDIA_UNAVAILABLE",
        status: response.status,
      });
    }
    return { ok: true, provider: this.name };
  }
}
