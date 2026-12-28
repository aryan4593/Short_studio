import { useCallback, useEffect, useState } from "react";
import { GenerateButton, StudioHeader } from "../components/studio.jsx";
import { useGenerateShort, useAuthorizedObjectUrl } from "../hooks/useShort.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clapperboard,
  Clock3,
  LoaderCircle,
  Plus,
  Save,
  Sparkles,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiRequest, fetchAuthorizedAssetBlob } from "../services/api.js";
import { Button } from "../components/ui/button.jsx";

const activeStatuses = new Set(["QUEUED", "ACTIVE"]);
const fieldClass =
  "w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-sm text-zinc-900 outline-none transition focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10 placeholder:text-zinc-500";
const selectClass = `${fieldClass} appearance-none`;

function useAuthorizedRequest(getToken) {
  return useCallback(
    async (path, options = {}) => {
      const token = getToken ? await getToken() : undefined;
      return apiRequest(path, { ...options, token });
    },
    [getToken],
  );
}

function PageFrame({ children, getToken, eyebrow = "Script studio", title, subtitle, action }) {
  return (
    <>
      <StudioHeader getToken={getToken} />
      <main className="mx-auto max-w-5xl px-5 pb-16 pt-7 sm:px-8 sm:pt-10">
        <Link to="/projects" className="text-link">
          <ArrowLeft size={15} />
          My projects
        </Link>
        <div className="editor-heading my-6">
          <div>
            <div className="eyebrow">{eyebrow}</div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-2 text-sm text-zinc-500">{subtitle}</p>}
          </div>
          {action}
        </div>
        {children}
      </main>
    </>
  );
}
function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium text-zinc-600">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-zinc-600">{hint}</span>}
    </label>
  );
}

function ErrorMessage({ children }) {
  return children ? (
    <div
      role="alert"
      className="rounded-xl border border-rose-400/15 bg-rose-400/[0.06] px-4 py-3 text-xs leading-relaxed text-rose-700"
    >
      {children}
    </div>
  ) : null;
}

function JobProgress({ job, error }) {
  if (!job && !error) return null;
  const progress = Math.max(0, Math.min(100, job?.progress ?? 0));
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">
            {job?.status === "COMPLETED"
              ? "Script ready"
              : job?.status === "FAILED" || error
                ? "Generation needs attention"
                : "Generating your script"}
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            {job?.currentStage ?? "Submitting to the background worker…"}
          </p>
        </div>
        {job && (
          <span className="rounded-full border border-violet-400/20 bg-violet-400/[0.08] px-2.5 py-1 text-xs text-violet-700">
            {job.status.toLowerCase()}
          </span>
        )}
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div
          className={`h-full rounded-full transition-all ${job?.status === "FAILED" ? "bg-rose-400" : "bg-violet-400"}`}
          style={{ width: `${progress}%` }}
        />
      </div>
      <ErrorMessage>{error ?? job?.errorMessage}</ErrorMessage>
    </section>
  );
}

function VisualPlannerPanel({ request, scriptId, scenes }) {
  const queryClient = useQueryClient();
  const [visualStyleId, setVisualStyleId] = useState("colorful-educational");
  const templatesQuery = useQuery({
    queryKey: ["visual-templates", scriptId],
    queryFn: async () => request(`/api/scripts/${scriptId}/visual-compositions/templates`),
  });
  const compositionsQuery = useQuery({
    queryKey: ["visual-compositions", scriptId],
    queryFn: async () => request(`/api/scripts/${scriptId}/visual-compositions`),
    refetchInterval: (query) =>
      query.state.data?.compositions?.some((item) => ["QUEUED", "GENERATING"].includes(item.status))
        ? 1_500
        : false,
  });
  const generateMutation = useMutation({
    mutationFn: async () =>
      request(`/api/scripts/${scriptId}/visual-compositions/generate`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: { visualStyleId },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["visual-compositions", scriptId] }),
  });
  const regenerateMutation = useMutation({
    mutationFn: async (sceneId) =>
      request(`/api/scripts/${scriptId}/visual-compositions/scenes/${sceneId}/regenerate`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["visual-compositions", scriptId] }),
  });

  const compositions = compositionsQuery.data?.compositions ?? [];
  const byScene = new Map(compositions.map((item) => [item.scriptSceneId, item]));
  const active = compositions.some((item) => ["QUEUED", "GENERATING"].includes(item.status));
  return (
    <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Visual compositions</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-500">
            Plan reusable visual elements for each scene. This creates structured composition data;
            it does not render animation or fetch media.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Visual style"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
            value={visualStyleId}
            onChange={(event) => setVisualStyleId(event.target.value)}
            disabled={active}
          >
            {(templatesQuery.data?.styles ?? []).map((style) => (
              <option key={style.id} value={style.id}>
                {style.id}
              </option>
            ))}
          </select>
          <Button
            type="button"
            className="h-9"
            disabled={active || generateMutation.isPending || templatesQuery.isLoading}
            onClick={() => generateMutation.mutate()}
          >
            {active || generateMutation.isPending ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            {compositions.length ? "Generate all scenes" : "Plan visuals"}
          </Button>
        </div>
      </div>
      <ErrorMessage>
        {templatesQuery.error?.message ??
          compositionsQuery.error?.message ??
          generateMutation.error?.message}
      </ErrorMessage>
      {templatesQuery.data?.templates?.length > 0 && (
        <p className="text-xs text-zinc-600">
          {templatesQuery.data.templates.length} templates ·{" "}
          {templatesQuery.data.categories.join(" · ")}
        </p>
      )}
      <div className="space-y-3">
        {scenes.map((scene) => {
          const record = byScene.get(scene.id);
          const composition = record?.composition;
          return (
            <article key={scene.id} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-violet-700">
                    Scene {scene.sceneNumber}
                  </h3>
                  <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] uppercase tracking-wide text-zinc-500">
                    {record?.status?.toLowerCase() ?? "not planned"}
                  </span>
                </div>
                {record && (
                  <Button
                    type="button"
                    className="h-8 px-3 text-xs"
                    disabled={active || regenerateMutation.isPending}
                    onClick={() => regenerateMutation.mutate(scene.id)}
                  >
                    {regenerateMutation.isPending && regenerateMutation.variables === scene.id ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    Regenerate scene
                  </Button>
                )}
              </div>
              {record?.generationError && (
                <p role="alert" className="mt-3 text-xs text-rose-700">
                  {record.generationError}
                </p>
              )}
              {composition && (
                <>
                  <div className="mt-3 text-xs text-zinc-600">
                    <strong className="text-zinc-800">{composition.templateId}</strong>
                    <span className="ml-2">{composition.selectionRationale}</span>
                  </div>
                  <pre className="mt-3 max-h-72 overflow-auto rounded-lg border border-zinc-200 bg-black/20 p-3 text-xs leading-relaxed text-zinc-600">
                    <code>{JSON.stringify(composition, null, 2)}</code>
                  </pre>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AuthorizedAudioPlayer({ path, getToken }) {
  const { url, error } = useAuthorizedObjectUrl(path, getToken);
  if (error) return <p className="text-xs text-rose-700">{error}</p>;
  if (!url) return <p className="text-xs text-zinc-500">Loading audio preview…</p>;
  return <audio controls src={url} className="mt-2 h-9 w-full" />;
}

function AuthorizedImagePreview({ path, alt, getToken }) {
  const { url, error } = useAuthorizedObjectUrl(path, getToken);
  if (error) return <p className="text-xs text-rose-700">{error}</p>;
  if (!url)
    return (
      <div className="flex h-32 items-center justify-center rounded-lg bg-black/20 text-xs text-zinc-500">
        Loading preview…
      </div>
    );
  return (
    <img
      src={url}
      alt={alt}
      className="h-44 w-full rounded-lg border border-zinc-200 object-cover"
    />
  );
}

function AuthorizedClipPreview({ path, getToken }) {
  const { url, error } = useAuthorizedObjectUrl(path, getToken);
  if (error) return <p className="text-xs text-rose-700">{error}</p>;
  if (!url)
    return (
      <div className="flex h-44 items-center justify-center rounded-lg bg-black/20 text-xs text-zinc-500">
        Loading clip preview…
      </div>
    );
  return (
    <video
      controls
      muted
      playsInline
      src={url}
      className="h-56 w-full rounded-lg border border-zinc-200 bg-black object-cover"
    />
  );
}

function formatMsShort(ms) {
  const seconds = (ms / 1_000).toFixed(2);
  return `${seconds}s`;
}

function MediaAssetsPanel({ request, getToken, scriptId, scenes }) {
  const queryClient = useQueryClient();
  const [options, setOptions] = useState({
    visualMode: "storyboard",
    mediaPreference: "video-or-image",
    generateImages: true,
    generateAudio: true,
    generateSubtitles: true,
  });
  const [activeJobId, setActiveJobId] = useState(null);
  const [replacementQueries, setReplacementQueries] = useState({});

  const mediaQuery = useQuery({
    queryKey: ["script-media", scriptId],
    queryFn: async () => request(`/api/scripts/${scriptId}/media`),
  });

  const jobQuery = useQuery({
    queryKey: ["generation-job", activeJobId],
    queryFn: async () => (await request(`/api/generation-jobs/${activeJobId}`)).job,
    enabled: Boolean(activeJobId),
    refetchInterval: (query) => (activeStatuses.has(query.state.data?.status) ? 1_000 : false),
  });

  useEffect(() => {
    if (["COMPLETED", "FAILED"].includes(jobQuery.data?.status)) {
      queryClient.invalidateQueries({ queryKey: ["script-media", scriptId] });
      queryClient.invalidateQueries({ queryKey: ["visual-compositions", scriptId] });
    }
  }, [jobQuery.data?.status, queryClient, scriptId]);

  const assets = mediaQuery.data?.assets ?? [];
  const prepareMutation = useMutation({
    mutationFn: async (replacement) =>
      request(`/api/scripts/${scriptId}/media/prepare`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: replacement
          ? {
              visualMode: "storyboard",
              mediaPreference: options.mediaPreference,
              generateAudio: false,
              generateSubtitles: false,
              force: true,
              ...replacement,
            }
          : { ...options, force: assets.length > 0 },
      }),
    onSuccess: (result) => {
      setActiveJobId(result.job.id);
    },
  });

  async function downloadSubtitle(assetId, format) {
    const token = getToken ? await getToken() : undefined;
    const suffix = format === "srt" ? "?format=srt" : "";
    const blob = await fetchAuthorizedAssetBlob(
      `/api/scripts/${scriptId}/media/assets/${assetId}/content${suffix}`,
      { token },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `subtitles.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const visualAssets = assets
    .filter((item) => ["VIDEO_CLIP", "IMAGE"].includes(item.type))
    .sort(
      (a, b) =>
        (a.metadata?.sceneNumber ?? 0) - (b.metadata?.sceneNumber ?? 0) ||
        (a.metadata?.shotIndex ?? 0) - (b.metadata?.shotIndex ?? 0),
    );
  const audioAssets = assets.filter((item) => item.type === "AUDIO");
  const subtitleAsset = assets.find((item) => item.type === "SUBTITLE");
  const usesMockMedia = visualAssets.some((item) => item.provider === "mock-media");
  const missingShots = mediaQuery.data?.missingShots ?? [];
  const isBusy =
    prepareMutation.isPending ||
    activeStatuses.has(jobQuery.data?.status) ||
    (Boolean(activeJobId) && jobQuery.isLoading);
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Media, voiceover & subtitles</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-500">
            Plan stock shots or animations from your script, then check the previews before
            rendering.
          </p>
        </div>
        <Button
          type="button"
          className="h-9"
          disabled={
            isBusy ||
            (!options.generateImages && !options.generateAudio && !options.generateSubtitles)
          }
          onClick={() => prepareMutation.mutate()}
        >
          {isBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {isBusy ? "Preparing media…" : assets.length ? "Refresh media" : "Prepare media"}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-zinc-600">
          <span className="mb-1.5 block">Visual sourcing mode</span>
          <select
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
            value={options.visualMode}
            disabled={isBusy}
            onChange={(event) =>
              setOptions((current) => ({ ...current, visualMode: event.target.value }))
            }
          >
            <option value="storyboard">Storyboard (matched footage, photos, or diagrams)</option>
            <option value="ai-animation">
              AI custom animations (code-driven, explains any topic)
            </option>
            <option value="script-driven">Stock photos / clips (animations if no match)</option>
            <option value="template">From template visual compositions</option>
          </select>
        </label>
        {["storyboard", "script-driven"].includes(options.visualMode) && (
          <label className="block text-xs text-zinc-600">
            <span className="mb-1.5 block">Clip preference</span>
            <select
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
              value={options.mediaPreference}
              disabled={isBusy || !options.generateImages}
              onChange={(event) =>
                setOptions((current) => ({ ...current, mediaPreference: event.target.value }))
              }
            >
              <option value="video-or-image">Prefer clips, then images</option>
              <option value="image-only">Photos / images only</option>
            </select>
          </label>
        )}
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-zinc-700">
        {[
          ["generateImages", "Scene visuals (clips / images)"],
          ["generateAudio", "Voiceover audio (TTS)"],
          ["generateSubtitles", "Subtitles (VTT / SRT)"],
        ].map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="accent-violet-400"
              checked={options[key]}
              disabled={isBusy}
              onChange={(event) =>
                setOptions((current) => ({ ...current, [key]: event.target.checked }))
              }
            />
            <span>{label}</span>
          </label>
        ))}
      </div>

      {usesMockMedia && (
        <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3 text-xs leading-relaxed text-amber-700">
          This script has placeholder visuals. Choose Refresh media to use stock visuals where
          available or generate scene animations.
        </div>
      )}

      <ErrorMessage>
        {mediaQuery.error?.message ??
          prepareMutation.error?.message ??
          (jobQuery.data?.status === "FAILED" ? jobQuery.data.errorMessage : null)}
      </ErrorMessage>

      {missingShots.length > 0 && (
        <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900" role="status">
          <p className="font-semibold">No suitable match for these storyboard shots</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {missingShots.map((shot) => (
              <li key={`${shot.sceneNumber}:${shot.shotIndex}`}>
                Scene {shot.sceneNumber}, shot {shot.shotIndex + 1} · {shot.description}
              </li>
            ))}
          </ul>
        </div>
      )}

      {options.visualMode === "storyboard" && (
        <details className="rounded-xl border border-zinc-200 p-3">
          <summary className="cursor-pointer text-xs font-semibold">Replace a scene visual</summary>
          <div className="mt-3 space-y-3">
            {scenes.map((scene) => (
              <div key={scene.id} className="space-y-1">
                <p className="text-xs text-zinc-600">
                  Scene {scene.sceneNumber} · {scene.narration}
                </p>
                <div className="flex gap-2">
                  <input
                    aria-label={`Stock search for scene ${scene.sceneNumber}`}
                    className={fieldClass}
                    maxLength={100}
                    placeholder="Search for a place or subject"
                    value={replacementQueries[scene.id] ?? ""}
                    onChange={(event) =>
                      setReplacementQueries((queries) => ({
                        ...queries,
                        [scene.id]: event.target.value,
                      }))
                    }
                  />
                  <Button
                    type="button"
                    disabled={isBusy || (replacementQueries[scene.id]?.trim().length ?? 0) < 3}
                    onClick={() =>
                      prepareMutation.mutate({
                        targetSceneId: scene.id,
                        stockQuery: replacementQueries[scene.id].trim(),
                      })
                    }
                  >
                    Find visual
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {audioAssets.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-zinc-800">
            Voiceover tracks ({audioAssets.length})
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {audioAssets.map((asset) => {
              const scene = sceneById.get(asset.scriptSceneId);
              return (
                <article
                  key={asset.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-violet-700">
                      Scene {scene?.sceneNumber ?? asset.metadata?.sceneNumber ?? "?"}
                    </span>
                    <span className="text-xs text-zinc-500">
                      {asset.provider} ·{" "}
                      {asset.metadata?.durationMs ? formatMsShort(asset.metadata.durationMs) : "—"}
                    </span>
                  </div>
                  {asset.metadata?.isMock && (
                    <p className="mt-1 text-xs text-amber-700/80">
                      Mock TTS test audio (configure Piper for neural voice).
                    </p>
                  )}
                  <AuthorizedAudioPlayer
                    path={`/api/scripts/${scriptId}/media/assets/${asset.id}/content`}
                    getToken={getToken}
                  />
                </article>
              );
            })}
          </div>
        </div>
      )}

      {subtitleAsset && (
        <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-zinc-800">
                Subtitles ({subtitleAsset.metadata?.cueCount ?? 0} cues)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Total duration{" "}
                {subtitleAsset.metadata?.totalDurationMs
                  ? formatMsShort(subtitleAsset.metadata.totalDurationMs)
                  : "—"}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                className="h-8 border border-zinc-200 bg-zinc-100 px-3 text-xs text-zinc-800 hover:bg-zinc-100"
                onClick={() => downloadSubtitle(subtitleAsset.id, "vtt")}
              >
                Download .vtt
              </Button>
              <Button
                type="button"
                className="h-8 border border-zinc-200 bg-zinc-100 px-3 text-xs text-zinc-800 hover:bg-zinc-100"
                onClick={() => downloadSubtitle(subtitleAsset.id, "srt")}
              >
                Download .srt
              </Button>
            </div>
          </div>
          <div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-zinc-200 bg-black/20 p-3 text-xs">
            {(subtitleAsset.metadata?.cues ?? []).map((cue) => (
              <div key={cue.index} className="flex gap-3">
                <span className="shrink-0 font-mono text-xs text-zinc-500">
                  {formatMsShort(cue.startMs)}–{formatMsShort(cue.endMs)}
                </span>
                <span className="text-zinc-800">{cue.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {visualAssets.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-zinc-900">Shot previews</h3>
          {scenes.map((scene) => {
            const shots = visualAssets.filter((asset) => asset.scriptSceneId === scene.id);
            if (!shots.length) return null;
            return (
              <section key={scene.id} className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-800">Scene {scene.sceneNumber}</h4>
                <p className="text-xs text-zinc-600">{scene.narration}</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {shots.map((asset) => {
                    const mediaPath = `/api/scripts/${scriptId}/media/assets/${asset.id}/content`;
                    const source =
                      asset.metadata?.landingUrl ??
                      asset.metadata?.pexelsUrl ??
                      asset.metadata?.pixabayUrl ??
                      "";
                    return (
                      <article
                        key={asset.id}
                        className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3"
                      >
                        {asset.type === "VIDEO_CLIP" ? (
                          <AuthorizedClipPreview path={mediaPath} getToken={getToken} />
                        ) : (
                          <AuthorizedImagePreview
                            path={mediaPath}
                            alt={asset.metadata?.description ?? "Scene visual"}
                            getToken={getToken}
                          />
                        )}
                        <p className="text-xs text-zinc-700">
                          {asset.metadata?.shotIndex != null
                            ? `Shot ${asset.metadata.shotIndex + 1} · `
                            : ""}
                          {asset.provider}
                        </p>
                        {asset.metadata?.description && (
                          <p className="text-xs text-zinc-700">{asset.metadata.description}</p>
                        )}
                        {asset.metadata?.attribution && (
                          <p className="text-xs text-zinc-500">{asset.metadata.attribution}</p>
                        )}
                        {/^https:\/\//i.test(source) && (
                          <a
                            href={source}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-violet-700 underline"
                          >
                            View source and license
                          </a>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

function VideoRenderPanel({ request, getToken, scriptId }) {
  const queryClient = useQueryClient();
  const [options, setOptions] = useState({
    renderMode: "cinematic",
    burnSubtitles: true,
    includeAudio: true,
  });
  const [activeJobId, setActiveJobId] = useState(null);

  const videosQuery = useQuery({
    queryKey: ["script-videos", scriptId],
    queryFn: async () => request(`/api/scripts/${scriptId}/videos`),
  });

  const jobQuery = useQuery({
    queryKey: ["generation-job", activeJobId],
    queryFn: async () => (await request(`/api/generation-jobs/${activeJobId}`)).job,
    enabled: Boolean(activeJobId),
    refetchInterval: (query) => (activeStatuses.has(query.state.data?.status) ? 1_000 : false),
  });

  useEffect(() => {
    if (["COMPLETED", "FAILED"].includes(jobQuery.data?.status)) {
      queryClient.invalidateQueries({ queryKey: ["script-videos", scriptId] });
      if (jobQuery.data.status === "COMPLETED") setActiveJobId(null);
    }
  }, [jobQuery.data?.status, queryClient, scriptId]);

  const renderMutation = useMutation({
    mutationFn: async () =>
      request(`/api/scripts/${scriptId}/videos/render`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: options,
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["script-videos", scriptId] });
      setActiveJobId(result.job.id);
    },
  });

  async function downloadVideo(videoId) {
    const token = getToken ? await getToken() : undefined;
    const blob = await fetchAuthorizedAssetBlob(
      `/api/scripts/${scriptId}/videos/${videoId}/content`,
      { token },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `short-${videoId}.mp4`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const videos = videosQuery.data?.videos ?? [];
  const isBusy =
    renderMutation.isPending ||
    activeStatuses.has(jobQuery.data?.status) ||
    (Boolean(activeJobId) && jobQuery.isLoading);

  return (
    <section
      id="render-video"
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Rendered video (1080×1920)</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-500">
            Compose scenes, voiceover audio, and subtitles into a vertical 30 FPS H.264/AAC MP4 with
            FFmpeg quality verification.
          </p>
        </div>
        <Button
          type="button"
          className="h-9"
          disabled={isBusy}
          onClick={() => renderMutation.mutate()}
        >
          {isBusy ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : (
            <Clapperboard size={14} />
          )}
          {isBusy ? "Rendering MP4…" : "Render video"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-700">
        <label className="flex items-center gap-2 text-xs text-zinc-600">
          <span>Style</span>
          <select
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-800"
            value={options.renderMode}
            disabled={isBusy}
            onChange={(event) =>
              setOptions((current) => ({ ...current, renderMode: event.target.value }))
            }
          >
            <option value="cinematic">Cinematic (full-bleed, no templates)</option>
            <option value="auto">Auto</option>
            <option value="template">Template overlays</option>
          </select>
        </label>
        {[
          ["burnSubtitles", "Burn subtitles into video"],
          ["includeAudio", "Include voiceover audio"],
        ].map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="accent-violet-400"
              checked={options[key]}
              disabled={isBusy}
              onChange={(event) =>
                setOptions((current) => ({ ...current, [key]: event.target.checked }))
              }
            />
            <span>{label}</span>
          </label>
        ))}
      </div>

      <ErrorMessage>
        {videosQuery.error?.message ??
          renderMutation.error?.message ??
          (jobQuery.data?.status === "FAILED" ? jobQuery.data.errorMessage : null)}
      </ErrorMessage>

      {videos.length > 0 && (
        <div className="space-y-3">
          {videos.map((video) => (
            <article
              key={video.id}
              className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-violet-700">
                    {video.width ?? 1080}×{video.height ?? 1920} · {video.frameRate ?? 30} fps
                  </span>
                  <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] uppercase tracking-wide text-zinc-600">
                    {video.status.toLowerCase()}
                  </span>
                  {video.durationMs && (
                    <span className="text-xs text-zinc-500">{formatMsShort(video.durationMs)}</span>
                  )}
                </div>
                {video.status === "COMPLETED" && (
                  <Button
                    type="button"
                    className="h-8 border border-zinc-200 bg-zinc-100 px-3 text-xs text-zinc-800 hover:bg-zinc-100"
                    onClick={() => downloadVideo(video.id)}
                  >
                    Download .mp4
                  </Button>
                )}
              </div>
              {video.errorMessage && (
                <p role="alert" className="text-xs text-rose-700">
                  {video.errorMessage}
                </p>
              )}
              {video.status === "COMPLETED" && (
                <AuthorizedVideoPlayer
                  path={`/api/scripts/${scriptId}/videos/${video.id}/content`}
                  getToken={getToken}
                />
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function AuthorizedVideoPlayer({ path, getToken }) {
  const { url, error } = useAuthorizedObjectUrl(path, getToken);
  if (error) return <p className="text-xs text-rose-700">{error}</p>;
  if (!url) return <p className="text-xs text-zinc-500">Loading video preview…</p>;
  return (
    <video
      controls
      src={url}
      className="mx-auto max-h-[520px] w-full max-w-[300px] rounded-xl border border-zinc-200 bg-black"
    />
  );
}

const initialConfig = {
  targetDuration: 45,
  language: "English",
  category: "Educational",
  targetAudience: "Curious general audience",
  tone: "Educational",
  style: "Facts",
  sceneCount: 6,
  includeCallToAction: true,
  callToActionPreference: "Follow for more videos like this",
};

export function ScriptGenerationPage({ getToken }) {
  const request = useAuthorizedRequest(getToken);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projectId } = useParams();
  const trackedJobId = searchParams.get("jobId");
  const [topic, setTopic] = useState("");
  const [config, setConfig] = useState(initialConfig);

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () =>
      (await request("/api/projects")).projects.find((project) => project.id === projectId) ?? null,
  });
  const jobQuery = useQuery({
    queryKey: ["generation-job", trackedJobId],
    queryFn: async () => (await request(`/api/generation-jobs/${trackedJobId}`)).job,
    enabled: Boolean(trackedJobId),
    refetchInterval: (query) => (activeStatuses.has(query.state.data?.status) ? 1_000 : false),
  });

  useEffect(() => {
    if (projectQuery.data && !topic) setTopic(projectQuery.data.prompt);
  }, [projectQuery.data, topic]);

  useEffect(() => {
    const scriptId = jobQuery.data?.result?.scriptId;
    if (jobQuery.data?.status === "COMPLETED" && scriptId)
      navigate(`/scripts/${scriptId}`, { replace: true });
  }, [jobQuery.data, navigate]);

  const generateMutation = useMutation({
    mutationFn: async () =>
      request("/api/scripts/generate", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: { projectId, topic: topic.trim(), config },
      }),
    onSuccess: (result) => setSearchParams({ jobId: result.job.id }),
  });

  function changeConfig(key, value) {
    setConfig((current) => ({ ...current, [key]: value }));
  }

  if (projectQuery.isLoading)
    return (
      <PageFrame getToken={getToken} title="Loading project…">
        <div className="text-sm text-zinc-500">Loading project settings.</div>
      </PageFrame>
    );
  if (projectQuery.isError || !projectQuery.data)
    return (
      <PageFrame getToken={getToken} title="Project unavailable">
        <ErrorMessage>
          {projectQuery.error?.message ?? "This project could not be found for your account."}
        </ErrorMessage>
      </PageFrame>
    );

  const isGenerating = activeStatuses.has(jobQuery.data?.status);
  return (
    <PageFrame
      getToken={getToken}
      eyebrow={projectQuery.data.title}
      title="Create a script"
      subtitle="Choose the pacing and tone for your Short. You can edit the draft before creating a video."
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-100 px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-zinc-700">{projectQuery.data.title}</div>
          <div className="mt-1 truncate text-xs text-zinc-600">{projectQuery.data.prompt}</div>
        </div>
        <Link
          to={`/projects/${projectId}/scripts`}
          className="shrink-0 text-xs text-violet-700 hover:text-violet-700"
        >
          Script history →
        </Link>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_300px]">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            generateMutation.mutate();
          }}
          className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6"
        >
          <Field label="Topic or prompt">
            <textarea
              className={`${fieldClass} resize-y`}
              rows={4}
              required
              minLength={8}
              maxLength={2_000}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="What should this Short explain?"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Target duration">
              <div className="relative">
                <select
                  className={selectClass}
                  value={config.targetDuration}
                  onChange={(event) => changeConfig("targetDuration", Number(event.target.value))}
                >
                  <option value={30}>30 seconds</option>
                  <option value={45}>45 seconds</option>
                  <option value={60}>60 seconds</option>
                </select>
                <ChevronDown
                  size={15}
                  className="pointer-events-none absolute right-3 top-3.5 text-zinc-600"
                />
              </div>
            </Field>
            <Field label="Language">
              <input
                className={fieldClass}
                value={config.language}
                onChange={(event) => changeConfig("language", event.target.value)}
                required
                maxLength={60}
              />
            </Field>
            <Field label="Category">
              <input
                className={fieldClass}
                value={config.category}
                onChange={(event) => changeConfig("category", event.target.value)}
                required
                maxLength={80}
                placeholder="Science, travel, history…"
              />
            </Field>
            <Field label="Target audience">
              <input
                className={fieldClass}
                value={config.targetAudience}
                onChange={(event) => changeConfig("targetAudience", event.target.value)}
                required
                maxLength={120}
              />
            </Field>
            <Field label="Tone">
              <select
                className={selectClass}
                value={config.tone}
                onChange={(event) => changeConfig("tone", event.target.value)}
              >
                {["Educational", "Entertaining", "Documentary", "Storytelling", "Motivational"].map(
                  (tone) => (
                    <option key={tone}>{tone}</option>
                  ),
                )}
              </select>
            </Field>
            <Field label="Style">
              <select
                className={selectClass}
                value={config.style}
                onChange={(event) => changeConfig("style", event.target.value)}
              >
                {["Faceless documentary", "Facts", "Explainer", "Story-based"].map((style) => (
                  <option key={style}>{style}</option>
                ))}
              </select>
            </Field>
            <Field label="Number of scenes">
              <select
                className={selectClass}
                value={config.sceneCount}
                onChange={(event) => changeConfig("sceneCount", Number(event.target.value))}
              >
                {[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((count) => (
                  <option key={count} value={count}>
                    {count} scenes
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                className="mt-0.5 accent-violet-400"
                type="checkbox"
                checked={config.includeCallToAction}
                onChange={(event) => changeConfig("includeCallToAction", event.target.checked)}
              />
              <span>
                <span className="block text-xs font-medium text-zinc-700">
                  Include a call to action
                </span>
                <span className="mt-1 block text-xs text-zinc-600">
                  Ask viewers to follow, comment, or watch another video.
                </span>
              </span>
            </label>
            {config.includeCallToAction && (
              <input
                className={`${fieldClass} mt-3`}
                value={config.callToActionPreference}
                onChange={(event) => changeConfig("callToActionPreference", event.target.value)}
                maxLength={200}
                aria-label="Call to action preference"
                placeholder="Optional CTA preference"
              />
            )}
          </div>
          <ErrorMessage>{generateMutation.error?.message}</ErrorMessage>
          <Button
            type="submit"
            disabled={generateMutation.isPending || isGenerating || topic.trim().length < 8}
            className="h-11 w-full sm:w-auto"
          >
            {generateMutation.isPending || isGenerating ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <Sparkles size={15} />
            )}
            {generateMutation.isPending || isGenerating ? "Generating draft…" : "Generate script"}
          </Button>
        </form>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-violet-400/10 bg-violet-400/[0.04] p-5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-violet-400/10 text-violet-700">
              <Clock3 size={16} />
            </div>
            <h2 className="mt-4 text-sm font-semibold text-zinc-800">Validated before review</h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-500">
              The worker checks scene timing, approximate voiceover duration, required content, and
              output structure. One correction attempt is allowed.
            </p>
          </div>
          <JobProgress job={jobQuery.data} error={jobQuery.error?.message} />
          {jobQuery.data?.status === "FAILED" && (
            <Button
              type="button"
              onClick={() => setSearchParams({})}
              className="w-full border border-zinc-200 bg-zinc-100 text-zinc-800 hover:bg-zinc-100"
            >
              <Plus size={14} /> Try again
            </Button>
          )}
          <p className="px-1 text-xs leading-relaxed text-zinc-500">
            No external research is performed. Review factual statements before publishing.
          </p>
        </aside>
      </div>
    </PageFrame>
  );
}

export function ProjectScriptsPage({ getToken }) {
  const request = useAuthorizedRequest(getToken);
  const { projectId } = useParams();
  const query = useQuery({
    queryKey: ["project-scripts", projectId],
    queryFn: async () => (await request(`/api/scripts/project/${projectId}`)).scripts,
  });
  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () =>
      (await request("/api/projects")).projects.find((item) => item.id === projectId) ?? null,
  });
  const title = projectQuery.data?.title ?? "Project scripts";

  return (
    <PageFrame
      getToken={getToken}
      eyebrow="SCRIPT HISTORY"
      title={title}
      subtitle="Review earlier script drafts, continue editing, or generate a new version."
    >
      <div className="mb-5 flex justify-end">
        <Link
          to={`/projects/${projectId}/scripts/new`}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-400"
        >
          <Plus size={14} /> New script
        </Link>
      </div>
      {query.isLoading ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
          Loading scripts…
        </div>
      ) : query.isError ? (
        <ErrorMessage>{query.error.message}</ErrorMessage>
      ) : query.data?.length ? (
        <div className="space-y-3">
          {query.data.map((script) => (
            <Link
              key={script.id}
              to={`/scripts/${script.id}`}
              className="block rounded-2xl border border-zinc-200 bg-white p-5 transition hover:border-violet-400/20"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-zinc-900">{script.title}</h2>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                    {script.hook}
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs ${script.status === "APPROVED" ? "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-700" : "border-amber-300/15 bg-amber-300/[0.06] text-amber-700"}`}
                >
                  {script.status.toLowerCase()}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap gap-3 text-xs text-zinc-600">
                <span>{script.totalDuration}s</span>
                <span>{script.scenes.length} scenes</span>
                <span>
                  {script.provider} · {script.modelName}
                </span>
                <span>{new Date(script.createdAt).toLocaleString()}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-zinc-200 bg-white px-6 py-12 text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-violet-400/[0.07] text-violet-700">
            <Sparkles size={18} />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-zinc-800">No scripts yet</h2>
          <p className="mt-2 text-xs text-zinc-600">
            Generate a draft for this project to see it here.
          </p>
        </div>
      )}
    </PageFrame>
  );
}

export function ScriptEditorPage({ getToken }) {
  const request = useAuthorizedRequest(getToken);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { scriptId } = useParams();
  const query = useQuery({
    queryKey: ["script", scriptId],
    queryFn: async () => (await request(`/api/scripts/${scriptId}`)).script,
  });
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    if (!query.data) return;
    const {
      title,
      hook,
      totalDuration,
      language,
      narration,
      scenes,
      callToAction,
      description,
      hashtags,
      status,
      configuration,
    } = query.data;
    setDraft({
      title,
      hook,
      totalDuration,
      language,
      narration,
      scenes,
      callToAction,
      description,
      hashtags,
      status,
      configuration,
    });
  }, [query.data]);

  const videoQuery = useQuery({
    queryKey: ["script-videos", scriptId],
    queryFn: () => request("/api/scripts/" + scriptId + "/videos"),
    refetchOnMount: "always",
    refetchInterval: (q) =>
      q.state.data?.videos.some((v) => activeStatuses.has(v.status)) ? 2000 : false,
  });
  const videos = videoQuery.data?.videos ?? [];
  const inProgress = videos.find((v) => activeStatuses.has(v.status));
  const dirty = Boolean(
    draft &&
    query.data &&
    JSON.stringify(editableFields(draft)) !== JSON.stringify(editableFields(query.data)),
  );
  const saveMutation = useMutation({
    mutationFn: async () =>
      request(`/api/scripts/${scriptId}`, { method: "PATCH", body: editableFields(draft) }),
    onSuccess: async ({ script }) => {
      setDraft((current) => ({ ...current, ...script }));
      await queryClient.invalidateQueries({ queryKey: ["script", scriptId] });
    },
  });
  const approveMutation = useMutation({
    mutationFn: async () => {
      if (dirty)
        await request(`/api/scripts/${scriptId}`, { method: "PATCH", body: editableFields(draft) });
      return request(`/api/scripts/${scriptId}/approve`, { method: "POST" });
    },
    onSuccess: async ({ script }) => {
      setDraft((current) => ({ ...current, status: script.status }));
      await queryClient.invalidateQueries({ queryKey: ["script", scriptId] });
    },
  });
  const regenerateMutation = useMutation({
    mutationFn: async () =>
      request(`/api/scripts/${scriptId}/regenerate`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      }),
    onSuccess: ({ job }) =>
      navigate(`/projects/${query.data.projectId}/scripts/new?jobId=${job.id}`),
  });

  const generate = useGenerateShort(getToken, async () => {
    if (dirty && draft.status === "DRAFT") await saveMutation.mutateAsync();
  });
  const busy =
    Boolean(inProgress) ||
    generate.isPending ||
    saveMutation.isPending ||
    approveMutation.isPending ||
    regenerateMutation.isPending;
  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function changeScene(index, field, value) {
    setDraft((current) => {
      const scenes = current.scenes.map((scene, i) =>
        i === index ? { ...scene, [field]: field === "duration" ? Number(value) : value } : scene,
      );
      return {
        ...current,
        scenes,
        narration:
          field === "narration"
            ? scenes.map((s) => s.narration.trim()).join(" ")
            : current.narration,
      };
    });
  }

  if (query.isError)
    return (
      <PageFrame getToken={getToken} title="Script unavailable">
        <ErrorMessage>{query.error.message}</ErrorMessage>
      </PageFrame>
    );
  if (query.isLoading || !draft)
    return (
      <PageFrame getToken={getToken} title="Loading script…">
        <div className="text-sm text-zinc-500">Loading your generated draft.</div>
      </PageFrame>
    );

  const approved = draft.status === "APPROVED";
  const locked = approved || busy;
  const total = draft.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  return (
    <PageFrame
      getToken={getToken}
      eyebrow={approved ? "APPROVED SCRIPT" : "SCRIPT DRAFT"}
      title={draft.title}
      subtitle={
        draft.totalDuration + " seconds · " + draft.scenes.length + " scenes · " + draft.language
      }
      action={
        inProgress ? (
          <Link to={"/create/" + inProgress.generationJobId} className="generate-btn">
            View progress
          </Link>
        ) : approved ? (
          <a href="#render-video" className="generate-btn">
            Go to render
          </a>
        ) : (
          <GenerateButton
            disabled={busy}
            pending={generate.isPending}
            onClick={() => generate.mutate({ scriptId })}
          />
        )
      }
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-zinc-500">
          {dirty
            ? "Your edits will be saved when you generate a video."
            : approved
              ? "This approved script is read-only."
              : "You can edit the narration below or generate a video now."}
        </span>
        <Link to={"/projects/" + query.data.projectId + "/scripts"} className="text-link">
          Script history
        </Link>
      </div>
      <div className="space-y-5">
        <ErrorMessage>
          {generate.error?.message ??
            saveMutation.error?.message ??
            approveMutation.error?.message ??
            regenerateMutation.error?.message}
        </ErrorMessage>
        {query.data.provider === "mock" && (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            This is a test script. Check all facts before sharing.
          </p>
        )}
        {videos.some((v) => v.status === "COMPLETED") && (
          <details className="editor-card">
            <summary>Previous videos</summary>
            {videos
              .filter((v) => v.status === "COMPLETED" && v.generationJobId)
              .map((v) => (
                <div className="mt-3" key={v.id}>
                  <Link className="text-link" to={"/create/" + v.generationJobId}>
                    <Clapperboard size={16} />
                    View video from {new Date(v.createdAt).toLocaleString()}
                  </Link>
                </div>
              ))}
          </details>
        )}
        <details className="editor-card">
          <summary>Title and description</summary>
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-violet-50 p-4 text-sm text-zinc-700">
              <h3 className="mb-1 font-semibold text-violet-800">Video prompt</h3>
              <p className="whitespace-pre-wrap break-words">{query.data.originalPrompt}</p>
            </div>
            <Field label="Video title">
              <input
                className={fieldClass}
                disabled={locked}
                maxLength={120}
                value={draft.title}
                onChange={(event) => change("title", event.target.value)}
              />
            </Field>
            <Field label="Opening hook">
              <textarea
                className={`${fieldClass} resize-y`}
                disabled={locked}
                rows={2}
                maxLength={400}
                value={draft.hook}
                onChange={(event) => change("hook", event.target.value)}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Call to action">
                <input
                  className={fieldClass}
                  disabled={locked}
                  maxLength={300}
                  value={draft.callToAction}
                  onChange={(event) => change("callToAction", event.target.value)}
                />
              </Field>
              <Field label="Language">
                <input
                  className={fieldClass}
                  disabled={locked}
                  maxLength={60}
                  value={draft.language}
                  onChange={(event) => change("language", event.target.value)}
                />
              </Field>
            </div>
            <Field label="YouTube description">
              <textarea
                className={`${fieldClass} resize-y`}
                disabled={locked}
                rows={3}
                maxLength={2_000}
                value={draft.description}
                onChange={(event) => change("description", event.target.value)}
              />
            </Field>
            <Field label="Hashtags" hint="Separate hashtags with spaces.">
              <input
                className={fieldClass}
                disabled={locked}
                value={draft.hashtags.join(" ")}
                onChange={(event) =>
                  change("hashtags", event.target.value.split(/\s+/).filter(Boolean))
                }
              />
            </Field>
          </div>
        </details>
        <section className="editor-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold tracking-tight">Scene narration</h2>
            <span
              className={
                total === draft.totalDuration ? "text-sm text-zinc-500" : "text-sm text-rose-700"
              }
            >
              {total} of {draft.totalDuration} seconds
            </span>
          </div>
          {draft.scenes.map((scene, index) => (
            <article key={scene.sceneNumber} className="border-t border-zinc-200 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-violet-700">Scene {scene.sceneNumber}</h3>
                <label className="flex items-center gap-2 text-xs text-zinc-500">
                  <Clock3 size={14} />
                  <input
                    className="rounded-lg border border-zinc-200 px-2 py-1.5 text-sm text-zinc-900"
                    type="number"
                    min="1"
                    max="60"
                    aria-label={"Scene " + scene.sceneNumber + " duration"}
                    disabled={locked}
                    value={scene.duration}
                    onChange={(e) => changeScene(index, "duration", e.target.value)}
                  />
                  sec
                </label>
              </div>
              <textarea
                aria-label={"Scene " + scene.sceneNumber + " narration"}
                className={fieldClass + " resize-y leading-relaxed"}
                rows={2}
                maxLength={1200}
                disabled={locked}
                value={scene.narration}
                onChange={(e) => changeScene(index, "narration", e.target.value)}
              />
              <details className="mt-2">
                <summary className="text-zinc-500">
                  <span className="text-xs font-semibold">Visuals and transition</span>
                </summary>
                <div className="mt-3 space-y-3">
                  <Field label="Visual description">
                    <textarea
                      className={`${fieldClass} resize-y`}
                      disabled={locked}
                      rows={2}
                      maxLength={500}
                      value={scene.visualDescription}
                      onChange={(event) =>
                        changeScene(index, "visualDescription", event.target.value)
                      }
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Mood">
                      <input
                        className={fieldClass}
                        disabled={locked}
                        maxLength={60}
                        value={scene.mood}
                        onChange={(event) => changeScene(index, "mood", event.target.value)}
                      />
                    </Field>
                    <Field label="Transition">
                      <input
                        className={fieldClass}
                        disabled={locked}
                        maxLength={60}
                        value={scene.transition}
                        onChange={(event) => changeScene(index, "transition", event.target.value)}
                      />
                    </Field>
                  </div>
                </div>
              </details>
            </article>
          ))}
        </section>
        {approved && (
          <>
            <MediaAssetsPanel
              request={request}
              getToken={getToken}
              scriptId={scriptId}
              scenes={query.data.scenes}
            />
            <VideoRenderPanel request={request} getToken={getToken} scriptId={scriptId} />
            <details className="rounded-2xl border border-zinc-200 bg-white p-4">
              <summary className="cursor-pointer text-xs font-medium text-zinc-600 hover:text-zinc-800">
                Advanced visual templates
              </summary>
              <div className="mt-4">
                <VisualPlannerPanel
                  request={request}
                  scriptId={scriptId}
                  scenes={query.data.scenes}
                />
              </div>
            </details>
          </>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {!approved && (
            <Button
              variant="secondary"
              disabled={busy || !dirty}
              onClick={() => saveMutation.mutate()}
            >
              <Save size={15} />
              {saveMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          )}
          {!approved && (
            <Button variant="secondary" disabled={busy} onClick={() => approveMutation.mutate()}>
              <Check size={15} />
              {approveMutation.isPending ? "Approving…" : "Approve and lock"}
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => regenerateMutation.mutate()}>
            <Sparkles size={15} />
            {regenerateMutation.isPending ? "Starting…" : "Rewrite script"}
          </Button>
          {saveMutation.isSuccess && !dirty && (
            <span className="text-xs text-emerald-700">Changes saved</span>
          )}
        </div>
        {!approved && (
          <p className="text-xs leading-relaxed text-zinc-500">
            Approving locks this version and opens advanced media controls. You can generate a
            private video while your script is still a draft.
          </p>
        )}
      </div>
    </PageFrame>
  );
}

function editableFields(draft) {
  return {
    title: draft.title,
    hook: draft.hook,
    totalDuration: draft.totalDuration,
    language: draft.language,
    narration: draft.narration,
    scenes: draft.scenes.map(
      ({ sceneNumber, duration, narration, visualDescription, mood, transition }) => ({
        sceneNumber,
        duration,
        narration,
        visualDescription,
        mood,
        transition,
      }),
    ),
    callToAction: draft.callToAction,
    description: draft.description,
    hashtags: draft.hashtags,
  };
}
