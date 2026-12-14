const apiBaseUrl = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** Fetches public liveness information for the dashboard status indicator. */
export async function getApiHealth() {
  const response = await fetch(`${apiBaseUrl}/api/health`);
  if (!response.ok) throw new Error("API health check failed");
  return response.json();
}

/** Returns the API's PostgreSQL and Redis readiness checks without hiding a 503 status. */
export async function getApiReadiness() {
  const response = await fetch(`${apiBaseUrl}/api/health/ready`);
  const payload = await response.json().catch(() => null);
  if (!response.ok && response.status !== 503) throw new Error("API readiness check failed");
  return payload;
}

/** Makes a JSON API request and includes a Clerk bearer token when available. */
export async function apiRequest(path, { method = "GET", body, headers = {}, token } = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? "The request could not be completed.");
    error.status = response.status;
    error.code = payload?.error?.code;
    error.issues = payload?.error?.issues ?? [];
    throw error;
  }
  return payload;
}

/** Fetches binary or text asset content with an optional Clerk bearer token. */
export async function fetchAuthorizedAssetBlob(path, { token } = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error("Could not load media asset content.");
  }
  return response.blob();
}
