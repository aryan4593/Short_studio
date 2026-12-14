import { visualCompositionSchema } from "../visual/compositionSchema.js";

const mimeToExtension = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

function assetDescriptorsFromComposition(composition) {
  const refs = [];

  if (Array.isArray(composition.elements)) {
    composition.elements.forEach((element, index) => {
      if ((element.type === "image" || element.type === "background") && element.asset) {
        refs.push({
          slotKey: `element:${element.id || index}`,
          asset: element.asset,
          assign(nextAsset) {
            composition.elements[index] = { ...element, asset: nextAsset };
          },
        });
      }
    });
  }

  if (composition.background?.type === "image" && composition.background.asset) {
    refs.push({
      slotKey: "background:main",
      asset: composition.background.asset,
      assign(nextAsset) {
        composition.background = { ...composition.background, asset: nextAsset };
      },
    });
  } else if (
    composition.background?.type === "layered" &&
    Array.isArray(composition.background.layers)
  ) {
    composition.background.layers.forEach((layer, index) => {
      if (layer.type === "image" && layer.asset) {
        refs.push({
          slotKey: `background:layer:${index}`,
          asset: layer.asset,
          assign(nextAsset) {
            composition.background.layers[index] = { ...layer, asset: nextAsset };
          },
        });
      }
    });
  }

  return refs;
}

/**
 * Lists all unresolved asset slots inside a visual composition.
 * @param {Record<string, any>} composition
 */
export function collectUnresolvedAssetRefs(composition) {
  return assetDescriptorsFromComposition(structuredClone(composition))
    .filter(({ asset }) => asset?.status === "unresolved")
    .map(({ slotKey, asset }) => ({ slotKey, asset }));
}

/**
 * Resolves all `unresolved` image/background asset references in a visual composition,
 * stores their bytes in asset storage, and updates the references to `status: "stored"`.
 * Already stored references are preserved untouched (unless `force` is true).
 *
 * @param {{
 *   composition: Record<string, any>,
 *   mediaProvider: import("@shorts/ai-providers/media-contract").MediaProvider,
 *   storage: ReturnType<import("@shorts/shared/storage").createLocalAssetStorage>,
 *   projectId: string,
 *   scriptId: string,
 *   sceneId: string,
 *   createAssetId?: (assetKey: string) => string,
 *   persistAsset?: (descriptor: Record<string, any>) => Promise<{ id: string }>,
 *   force?: boolean,
 * }} params
 */
export async function resolveCompositionAssets({
  composition,
  mediaProvider,
  storage,
  projectId,
  scriptId,
  sceneId,
  createAssetId,
  persistAsset,
  force = false,
}) {
  const nextComposition = structuredClone(composition);
  const slots = assetDescriptorsFromComposition(nextComposition);
  const resolvedAssets = [];

  for (const slot of slots) {
    const current = slot.asset;
    const isUnresolved = current?.status === "unresolved";
    const needsResolution = isUnresolved || (force && current?.description);
    if (!needsResolution) continue;

    const resolved = await mediaProvider.resolveImage({
      description: current.description,
      generationRequest: current.generationRequest,
      aspectRatio: nextComposition.aspectRatio ?? "9:16",
      style: nextComposition.visualStyleId,
    });

    const extension = mimeToExtension[resolved.mimeType] ?? "bin";
    const safeSlot = slot.slotKey.replace(/[^a-zA-Z0-9_-]/gu, "-");
    const storageKey = `${projectId}/${scriptId}/images/${sceneId}-${safeSlot}.${extension}`;
    const stored = await storage.putObject({ key: storageKey, body: resolved.bytes });
    const assetKey = `image:${sceneId}:${slot.slotKey}`;
    const descriptor = {
      assetKey,
      slotKey: slot.slotKey,
      storageKey: stored.storageKey,
      sizeBytes: stored.sizeBytes,
      mimeType: resolved.mimeType,
      provider: resolved.provider,
      providerAssetId: resolved.providerAssetId,
      metadata: {
        ...(resolved.metadata ?? {}),
        width: resolved.width,
        height: resolved.height,
        license: resolved.license,
        attribution: resolved.attribution,
        description: current.description,
        generationRequest: current.generationRequest,
        slotKey: slot.slotKey,
      },
    };
    const persisted = persistAsset ? await persistAsset(descriptor) : null;
    const storageAssetId = persisted?.id ?? (createAssetId ? createAssetId(assetKey) : assetKey);

    slot.assign({
      status: "stored",
      storageAssetId,
      provider: resolved.provider,
      providerAssetId: resolved.providerAssetId,
      ...(current.description ? { description: current.description } : {}),
      ...(current.generationRequest ? { generationRequest: current.generationRequest } : {}),
    });

    resolvedAssets.push({
      ...descriptor,
      storageAssetId,
    });
  }

  const validatedComposition = visualCompositionSchema.parse(nextComposition);
  return {
    composition: validatedComposition,
    resolvedAssets,
  };
}
