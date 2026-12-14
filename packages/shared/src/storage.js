import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const safeKeySegmentPattern = /^[a-zA-Z0-9._-]+$/u;

/**
 * Validates and normalizes a relative storage key so callers cannot escape the storage root.
 * @param {string} key
 */
export function normalizeStorageKey(key) {
  if (typeof key !== "string" || !key.trim()) {
    throw new Error("Storage key must be a non-empty string.");
  }
  const normalized = key.replaceAll("\\", "/").replace(/^\/+/u, "");
  const segments = normalized.split("/").filter(Boolean);
  if (!segments.length) {
    throw new Error("Storage key must contain at least one path segment.");
  }
  for (const segment of segments) {
    if (segment === "." || segment === ".." || !safeKeySegmentPattern.test(segment)) {
      throw new Error(`Unsafe storage key segment: ${segment}`);
    }
  }
  return segments.join("/");
}

/**
 * Local filesystem object storage adapter for generated media assets.
 * @param {{ rootDir?: string }} [options]
 */
export function createLocalAssetStorage({
  rootDir = path.resolve(process.cwd(), "storage/media"),
} = {}) {
  const resolvedRoot = path.resolve(rootDir);

  function resolvePath(key) {
    const safeKey = normalizeStorageKey(key);
    const fullPath = path.resolve(resolvedRoot, safeKey);
    const relative = path.relative(resolvedRoot, fullPath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error("Resolved storage path escapes storage root.");
    }
    return { safeKey, fullPath };
  }

  return {
    rootDir: resolvedRoot,
    resolvePath(key) {
      return resolvePath(key).fullPath;
    },
    async putObject({ key, body }) {
      const { safeKey, fullPath } = resolvePath(key);
      const buffer = Buffer.isBuffer(body)
        ? body
        : body instanceof Uint8Array
          ? Buffer.from(body)
          : Buffer.from(String(body), "utf8");
      await mkdir(path.dirname(fullPath), { recursive: true });
      await writeFile(fullPath, buffer);
      return {
        storageKey: safeKey,
        sizeBytes: buffer.byteLength,
      };
    },
    async getObject(key) {
      const { fullPath } = resolvePath(key);
      return readFile(fullPath);
    },
    async exists(key) {
      const { fullPath } = resolvePath(key);
      try {
        const info = await stat(fullPath);
        return info.isFile();
      } catch (error) {
        if (error?.code === "ENOENT") return false;
        throw error;
      }
    },
    async deleteObject(key) {
      const { fullPath } = resolvePath(key);
      await rm(fullPath, { force: true });
    },
  };
}
