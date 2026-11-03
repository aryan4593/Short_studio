export class LLMProviderError extends Error {
  constructor(message, { code = "LLM_PROVIDER_ERROR", status, cause } = {}) {
    super(message, { cause });
    this.name = "LLMProviderError";
    this.code = code;
    this.status = status;
  }
}

export class LLMResponseError extends Error {
  constructor(message, raw = "") {
    super(message);
    this.name = "LLMResponseError";
    this.raw = raw;
  }
}

export function parseJsonOutput(text) {
  const raw = typeof text === "string" ? text.trim() : "";
  const content = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    return JSON.parse(content);
  } catch {
    throw new LLMResponseError("The configured LLM returned invalid JSON.", raw);
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let nextRequestSlotAt = 0;

async function paceRequest(minRequestIntervalMs, sleepFn) {
  if (minRequestIntervalMs <= 0) return;
  const now = Date.now();
  const requestSlotAt = Math.max(now, nextRequestSlotAt);
  nextRequestSlotAt = requestSlotAt + minRequestIntervalMs;
  if (requestSlotAt > now) await sleepFn(requestSlotAt - now);
}

function statusCode(status) {
  if (status === 401) return "LLM_AUTH_ERROR";
  if (status === 403) return "LLM_FORBIDDEN";
  if (status === 429) return "LLM_RATE_LIMITED";
  if (status >= 500) return "LLM_SERVER_ERROR";
  return "LLM_HTTP_ERROR";
}

/** HTTP boundary shared by providers; transient errors use 1s, 2s, 4s exponential waits by default. */
export async function requestJson(
  fetchFn,
  url,
  options,
  timeoutMs,
  providerName,
  { maxRetries = 3, baseDelayMs = 1_000, minRequestIntervalMs = 0, sleepFn = wait } = {},
) {
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      await paceRequest(minRequestIntervalMs, sleepFn);
      response = await fetchFn(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      const isTimeout = cause?.name === "TimeoutError" || cause?.name === "AbortError";
      const isConnectionFailure =
        cause instanceof TypeError ||
        [
          "ECONNRESET",
          "ECONNREFUSED",
          "EAI_AGAIN",
          "ENOTFOUND",
          "UND_ERR_CONNECT_TIMEOUT",
        ].includes(cause?.code);
      const retryable = (isTimeout || isConnectionFailure) && attempt < maxRetries;
      if (retryable) {
        await sleepFn(baseDelayMs * 2 ** attempt);
        continue;
      }
      throw new LLMProviderError(
        `${providerName} request ${isTimeout ? "timed out" : "could not connect"}.`,
        { code: isTimeout ? "LLM_TIMEOUT" : "LLM_UNAVAILABLE", cause },
      );
    }
    if (!response.ok) {
      const status = response.status;
      const errorPayload = await response
        .clone()
        .json()
        .catch(() => null);
      const providerMessage = errorPayload?.error?.message;
      const retryMessage =
        typeof providerMessage === "string"
          ? /try again in\s+([\d.]+)\s*s/iu.exec(providerMessage)
          : null;
      const retryAfterHeader = Number(response.headers?.get?.("retry-after"));
      const retryAfterMs =
        Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? retryAfterHeader * 1_000
          : retryMessage
            ? Number(retryMessage[1]) * 1_000
            : null;
      const isDailyQuotaExhausted =
        typeof providerMessage === "string" &&
        /free_tier_requests|requests per day limit exceeded|daily quota/iu.test(providerMessage);
      const retryable =
        (response.status === 429 || response.status >= 500) &&
        !isDailyQuotaExhausted &&
        attempt < maxRetries;
      if (retryable) {
        await sleepFn(retryAfterMs ? Math.min(retryAfterMs, 60_000) : baseDelayMs * 2 ** attempt);
        continue;
      }
      const safeProviderMessage =
        typeof providerMessage === "string"
          ? providerMessage.replace(/AIza[\w-]{20,}/gu, "[redacted]").slice(0, 500)
          : null;
      throw new LLMProviderError(
        `${providerName} returned HTTP ${status}.${safeProviderMessage ? ` ${safeProviderMessage}` : ""}`,
        {
          code: statusCode(status),
          status,
        },
      );
    }
    try {
      return await response.json();
    } catch {
      throw new LLMProviderError(`${providerName} returned an invalid response body.`, {
        code: "LLM_RESPONSE_ERROR",
      });
    }
  }
}
