import { useCallback, useEffect, useState } from "react";
import { UserButton } from "@clerk/react";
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
import { apiRequest } from "../services/api.js";
import { Button } from "../components/ui/button.jsx";

const activeStatuses = new Set(["QUEUED", "ACTIVE"]);
const fieldClass =
  "w-full rounded-xl border border-white/[0.08] bg-[#0b0d13] px-3.5 py-3 text-sm text-zinc-100 outline-none transition focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10 placeholder:text-zinc-700";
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

function PageFrame({ children, getToken, eyebrow = "SCRIPT STUDIO", title, subtitle }) {
  return (
    <div className="min-h-screen bg-[#090b10] text-zinc-100">
      <header className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-white/[0.06] bg-[#090b10]/90 px-5 backdrop-blur-xl sm:px-8">
        <Link to="/dashboard" className="flex items-center gap-3">
          <div className="brand-mark">
            <Clapperboard size={17} />
          </div>
          <span className="text-sm font-semibold tracking-tight">
            shorts<span className="text-violet-400">.</span>studio
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-[10px] uppercase tracking-[0.14em] text-zinc-600 sm:inline">
            {eyebrow}
          </span>
          {getToken && <UserButton />}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-14 pt-8 sm:px-8 sm:pt-10">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-xs text-zinc-500 transition hover:text-zinc-200"
        >
          <ArrowLeft size={14} /> Back to projects
        </Link>
        <div className="mt-6">
          <div className="eyebrow">
            <span className="size-1.5 rounded-full bg-violet-400" /> {eyebrow}
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-white sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-500">{subtitle}</p>
          )}
        </div>
        <div className="mt-7">{children}</div>
      </main>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium text-zinc-400">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[10px] text-zinc-600">{hint}</span>}
    </label>
  );
}

function ErrorMessage({ children }) {
  return children ? (
    <div
      role="alert"
      className="rounded-xl border border-rose-400/15 bg-rose-400/[0.06] px-4 py-3 text-xs leading-relaxed text-rose-200"
    >
      {children}
    </div>
  ) : null;
}

function JobProgress({ job, error }) {
  if (!job && !error) return null;
  const progress = Math.max(0, Math.min(100, job?.progress ?? 0));
  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#101219] p-5" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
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
          <span className="rounded-full border border-violet-400/20 bg-violet-400/[0.08] px-2.5 py-1 text-[10px] text-violet-200">
            {job.status.toLowerCase()}
          </span>
        )}
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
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
    <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#101219] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Visual compositions</h2>
          <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-zinc-500">
            Plan reusable visual elements for each scene. This creates structured composition data;
            it does not render animation or fetch media.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Visual style"
            className="rounded-xl border border-white/[0.08] bg-[#0b0d13] px-3 py-2 text-xs text-zinc-200"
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
        <p className="text-[10px] text-zinc-600">
          {templatesQuery.data.templates.length} templates ·{" "}
          {templatesQuery.data.categories.join(" · ")}
        </p>
      )}
      <div className="space-y-3">
        {scenes.map((scene) => {
          const record = byScene.get(scene.id);
          const composition = record?.composition;
          return (
            <article
              key={scene.id}
              className="rounded-xl border border-white/[0.06] bg-[#0b0d13] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-violet-200">
                    Scene {scene.sceneNumber}
                  </h3>
                  <span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[9px] uppercase tracking-wide text-zinc-500">
                    {record?.status?.toLowerCase() ?? "not planned"}
                  </span>
                </div>
                {record && (
                  <Button
                    type="button"
                    className="h-8 px-3 text-[10px]"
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
                <p role="alert" className="mt-3 text-xs text-rose-300">
                  {record.generationError}
                </p>
              )}
              {composition && (
                <>
                  <div className="mt-3 text-[11px] text-zinc-400">
                    <strong className="text-zinc-200">{composition.templateId}</strong>
                    <span className="ml-2">{composition.selectionRationale}</span>
                  </div>
                  <pre className="mt-3 max-h-72 overflow-auto rounded-lg border border-white/[0.05] bg-black/20 p-3 text-[10px] leading-relaxed text-zinc-400">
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
      subtitle="Choose the pacing and voice for your Short. The worker will generate and validate a draft before it appears in your script history."
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-zinc-300">{projectQuery.data.title}</div>
          <div className="mt-1 truncate text-[10px] text-zinc-600">{projectQuery.data.prompt}</div>
        </div>
        <Link
          to={`/projects/${projectId}/scripts`}
          className="shrink-0 text-xs text-violet-300 hover:text-violet-200"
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
          className="space-y-5 rounded-2xl border border-white/[0.07] bg-[#101219] p-5 sm:p-6"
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
          <div className="rounded-xl border border-white/[0.06] bg-[#0b0d13] p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                className="mt-0.5 accent-violet-400"
                type="checkbox"
                checked={config.includeCallToAction}
                onChange={(event) => changeConfig("includeCallToAction", event.target.checked)}
              />
              <span>
                <span className="block text-xs font-medium text-zinc-300">
                  Include a call to action
                </span>
                <span className="mt-1 block text-[10px] text-zinc-600">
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
            <div className="flex size-9 items-center justify-center rounded-xl bg-violet-400/10 text-violet-200">
              <Clock3 size={16} />
            </div>
            <h2 className="mt-4 text-sm font-semibold text-zinc-200">Validated before review</h2>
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
              className="w-full border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07]"
            >
              <Plus size={14} /> Try again
            </Button>
          )}
          <p className="px-1 text-[10px] leading-relaxed text-zinc-700">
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
    queryKey: ["projects"],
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
        <div className="rounded-2xl border border-white/[0.06] bg-[#101219] p-6 text-sm text-zinc-500">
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
              className="block rounded-2xl border border-white/[0.07] bg-[#101219] p-5 transition hover:border-violet-400/20"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-zinc-100">{script.title}</h2>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                    {script.hook}
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[10px] ${script.status === "APPROVED" ? "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300" : "border-amber-300/15 bg-amber-300/[0.06] text-amber-200"}`}
                >
                  {script.status.toLowerCase()}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap gap-3 text-[10px] text-zinc-600">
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
        <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#101219] px-6 py-12 text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-violet-400/[0.07] text-violet-300">
            <Sparkles size={18} />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-zinc-200">No scripts yet</h2>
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

  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function changeScene(index, field, value) {
    setDraft((current) => ({
      ...current,
      scenes: current.scenes.map((scene, sceneIndex) =>
        sceneIndex === index
          ? { ...scene, [field]: field === "duration" ? Number(value) : value }
          : scene,
      ),
    }));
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

  const locked = draft.status === "APPROVED";
  return (
    <PageFrame
      getToken={getToken}
      eyebrow="SCRIPT EDITOR"
      title={draft.title}
      subtitle={`${draft.totalDuration} seconds · ${draft.scenes.length} scenes · ${query.data.provider} / ${query.data.modelName}`}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-1 text-[10px] ${locked ? "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300" : "border-amber-300/15 bg-amber-300/[0.06] text-amber-200"}`}
          >
            {draft.status.toLowerCase()}
          </span>
          <span className="text-[10px] text-zinc-600">
            Saved {new Date(query.data.updatedAt).toLocaleString()}
          </span>
        </div>
        <Link
          to={`/projects/${query.data.projectId}/scripts`}
          className="text-xs text-violet-300 hover:text-violet-200"
        >
          All project scripts →
        </Link>
      </div>
      {query.data.provider === "mock" && (
        <div className="mb-4 rounded-xl border border-amber-300/15 bg-amber-300/[0.05] px-4 py-3 text-xs text-amber-100">
          Test output only: this script is mock data, not factual research or production content.
        </div>
      )}
      <div className="space-y-5">
        <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#101219] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">Script details</h2>
            <span className="text-[10px] text-zinc-600">
              {locked ? "Approved scripts are locked" : "Draft can be edited"}
            </span>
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
          <Field label="Complete narration">
            <textarea
              className={`${fieldClass} resize-y leading-relaxed`}
              disabled={locked}
              rows={8}
              maxLength={8_000}
              value={draft.narration}
              onChange={(event) => change("narration", event.target.value)}
            />
            <span className="mt-1 block text-right text-[10px] text-zinc-700">
              {draft.narration.trim().split(/\s+/).filter(Boolean).length} words
            </span>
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
        </section>

        <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#101219] p-5 sm:p-6">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Scene breakdown</h2>
            <p className="mt-1 text-[11px] text-zinc-600">
              Scene timings must add up to {draft.configuration.targetDuration} seconds.
            </p>
          </div>
          {draft.scenes.map((scene, index) => (
            <article
              key={scene.sceneNumber}
              className="rounded-xl border border-white/[0.06] bg-[#0b0d13] p-4"
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-violet-200">Scene {scene.sceneNumber}</h3>
                <Field label="Duration (seconds)">
                  <input
                    type="number"
                    min="1"
                    max="60"
                    disabled={locked}
                    className={`${fieldClass} w-28`}
                    value={scene.duration}
                    onChange={(event) => changeScene(index, "duration", event.target.value)}
                  />
                </Field>
              </div>
              <div className="space-y-3">
                <Field label="Narration">
                  <textarea
                    className={`${fieldClass} resize-y`}
                    disabled={locked}
                    rows={3}
                    maxLength={1_200}
                    value={scene.narration}
                    onChange={(event) => changeScene(index, "narration", event.target.value)}
                  />
                </Field>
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
            </article>
          ))}
          <div className="flex items-center justify-between rounded-xl border border-white/[0.05] px-4 py-3 text-xs">
            <span className="text-zinc-500">Scene duration total</span>
            <strong
              className={
                draft.scenes.reduce((sum, scene) => sum + Number(scene.duration), 0) ===
                draft.configuration.targetDuration
                  ? "text-emerald-300"
                  : "text-rose-300"
              }
            >
              {draft.scenes.reduce((sum, scene) => sum + Number(scene.duration), 0)} /{" "}
              {draft.configuration.targetDuration}s
            </strong>
          </div>
        </section>

        {locked && (
          <VisualPlannerPanel request={request} scriptId={scriptId} scenes={query.data.scenes} />
        )}

        <ErrorMessage>
          {saveMutation.error?.message ??
            approveMutation.error?.message ??
            regenerateMutation.error?.message}
        </ErrorMessage>
        <div className="flex flex-wrap gap-3">
          {!locked && (
            <Button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="h-10"
            >
              <Save size={14} />
              {saveMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          )}
          {!locked && (
            <Button
              type="button"
              disabled={approveMutation.isPending || saveMutation.isPending}
              onClick={() => approveMutation.mutate()}
              className="h-10 border border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200 hover:bg-emerald-400/[0.14]"
            >
              <Check size={14} />
              {approveMutation.isPending ? "Approving…" : "Approve script"}
            </Button>
          )}
          <Button
            type="button"
            disabled={regenerateMutation.isPending}
            onClick={() => regenerateMutation.mutate()}
            className="h-10 border border-white/[0.08] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07]"
          >
            <Sparkles size={14} />
            {regenerateMutation.isPending ? "Queuing…" : "Regenerate"}
          </Button>
          {saveMutation.isSuccess && (
            <span className="self-center text-xs text-emerald-300">Changes saved</span>
          )}
        </div>
        <p className="text-[10px] leading-relaxed text-zinc-700">
          Generated scripts are drafts. No external research is performed, so verify facts before
          publishing. Image/video generation, audio, and publishing are not included in this phase.
        </p>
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
