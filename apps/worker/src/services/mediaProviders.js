import {
  MockMediaProvider,
  MockTTSProvider,
  OpenverseMediaProvider,
  PexelsMediaProvider,
  PiperTTSProvider,
  PixabayMediaProvider,
} from "@shorts/ai-providers";
import { createLocalAssetStorage } from "@shorts/shared/storage";
import { workerConfig } from "../config/env.js";

export function createConfiguredMediaProvider() {
  if (workerConfig.mediaProvider === "openverse") {
    return new OpenverseMediaProvider();
  }
  if (workerConfig.mediaProvider === "pixabay") {
    return new PixabayMediaProvider({ apiKey: workerConfig.pixabayApiKey });
  }
  if (workerConfig.mediaProvider === "pexels") {
    return new PexelsMediaProvider({ apiKey: workerConfig.pexelsApiKey });
  }
  return new MockMediaProvider();
}

export function createConfiguredTTSProvider() {
  if (workerConfig.ttsProvider === "piper") {
    return new PiperTTSProvider({
      binPath: workerConfig.piperBinPath,
      modelPath: workerConfig.piperModelPath,
    });
  }
  return new MockTTSProvider();
}

export function createConfiguredAssetStorage() {
  return createLocalAssetStorage({ rootDir: workerConfig.mediaStorageDir });
}
