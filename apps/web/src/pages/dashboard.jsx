import { useCallback, useState } from "react";
import { useAuth, SignInButton, SignUpButton, UserButton } from "@clerk/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  Check,
  ChevronDown,
  Clapperboard,
  Clock3,
  FolderOpen,
  LayoutDashboard,
  LoaderCircle,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import { apiRequest, getApiReadiness } from "../services/api.js";
import { Button } from "../components/ui/button.jsx";

const activeJobStatuses = new Set(["QUEUED", "ACTIVE"]);

function Sidebar() {
  return (
    <aside className="sidebar-shell fixed inset-y-0 left-0 z-20 hidden w-[252px] flex-col border-r border-white/[0.065] bg-[#0c0e14] lg:flex">
      <div className="flex h-[76px] items-center gap-3 px-6">
        <div className="brand-mark">
          <Clapperboard size={18} strokeWidth={2.2} />
        </div>
        <div className="leading-tight">
          <div className="text-[14px] font-semibold tracking-[-0.02em] text-white">
            shorts<span className="text-violet-400">.</span>studio
          </div>
          <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-600">
            creator workspace
          </div>
        </div>
      </div>

      <div className="px-4 pt-7">
        <div className="section-label px-3">Workspace</div>
        <nav className="mt-2 space-y-1">
          <div className="nav-link nav-link-active">
            <LayoutDashboard size={17} strokeWidth={1.8} />
            <span>Overview</span>
            <span className="ml-auto size-1.5 rounded-full bg-violet-400" />
          </div>
          <div className="nav-link cursor-not-allowed opacity-45">
            <FolderOpen size={17} strokeWidth={1.8} />
            <span>My projects</span>
            <span className="ml-auto text-[9px] uppercase tracking-wider text-zinc-700">Soon</span>
          </div>
        </nav>
      </div>

      <div className="mt-8 px-4">
        <div className="section-label px-3">Your studio</div>
        <div className="mt-2 px-3 py-2 text-[11px] leading-relaxed text-zinc-700">
          Projects you create will appear in your workspace.
        </div>
      </div>

      <div className="mt-auto px-4 pb-4">
        <div className="plan-card mb-4 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-200">Creator workspace</span>
            <span className="rounded-full border border-violet-400/20 bg-violet-400/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-violet-300">
              Ready
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
            Generate and edit scripts with your configured LLM provider.
          </p>
        </div>
        <div className="nav-link cursor-not-allowed opacity-45">
          <Settings2 size={17} strokeWidth={1.8} />
          <span>Settings</span>
          <span className="ml-auto text-[9px] uppercase tracking-wider text-zinc-700">Soon</span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
          {!import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ? (
            <>
              <div className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-violet-300 to-fuchsia-500 text-xs font-bold text-white">
                L
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-200">Local development</div>
                <div className="mt-0.5 text-[10px] text-zinc-600">Clerk is not configured</div>
              </div>
              <ChevronDown size={14} className="text-zinc-600" />
            </>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-200">Signed-in account</div>
                <div className="mt-0.5 text-[10px] text-zinc-600">Managed by Clerk</div>
              </div>
              <UserButton />
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function HealthPill() {
  const { data, isError, isLoading } = useQuery({
    queryKey: ["api-readiness"],
    queryFn: getApiReadiness,
    refetchInterval: 15_000,
  });
  const ready = data?.status === "ready";
  const label = isLoading
    ? "Checking services"
    : isError
      ? "API unavailable"
      : ready
        ? "Services ready"
        : "Waiting for services";
  const color = ready ? "bg-emerald-400" : isError ? "bg-rose-400" : "bg-amber-300";
  return (
    <div className="flex items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.025] px-3 py-1.5">
      <span className={`size-2 rounded-full ${color}`} />
      <span className="text-[11px] text-zinc-400">{label}</span>
    </div>
  );
}

function StatCard({ label, value, note, icon: Icon }) {
  return (
    <div className="stat-card rounded-2xl border border-white/[0.065] bg-[#101219] p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-500">{label}</span>
        <span className="flex size-8 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.025] text-zinc-500">
          <Icon size={15} />
        </span>
      </div>
      <div className="mt-3">
        <div className="text-[27px] font-semibold tracking-[-0.05em] text-zinc-100">{value}</div>
        <div className="mt-1 text-[10px] text-zinc-600">{note}</div>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const appearance =
    {
      QUEUED: "border-amber-300/15 bg-amber-300/[0.07] text-amber-200",
      ACTIVE: "border-violet-400/20 bg-violet-400/[0.08] text-violet-200",
      COMPLETED: "border-emerald-400/15 bg-emerald-400/[0.07] text-emerald-300",
      FAILED: "border-rose-400/15 bg-rose-400/[0.07] text-rose-300",
      CANCELLED: "border-white/10 bg-white/[0.04] text-zinc-400",
    }[status] ?? "border-white/10 bg-white/[0.04] text-zinc-400";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${appearance}`}
    >
      {status === "ACTIVE" && <LoaderCircle size={11} className="animate-spin" />}
      {status === "COMPLETED" && <Check size={11} />}
      {(status ?? "UNKNOWN").toLowerCase()}
    </span>
  );
}

function DashboardContent({ getToken }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [latestSubmission, setLatestSubmission] = useState(null);

  const request = useCallback(
    async (path, options = {}) => {
      const token = getToken ? await getToken() : undefined;
      return apiRequest(path, { ...options, token });
    },
    [getToken],
  );

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => request("/api/projects"),
    refetchInterval: (query) => {
      const projects = query.state.data?.projects ?? [];
      return projects.some((project) => activeJobStatuses.has(project.generationJobs?.[0]?.status))
        ? 1_500
        : false;
    },
  });

  const activeJobQuery = useQuery({
    queryKey: ["generation-job", latestSubmission?.job?.id],
    queryFn: async () => {
      const result = await request(`/api/generation-jobs/${latestSubmission.job.id}`);
      return result.job;
    },
    enabled: Boolean(latestSubmission?.job?.id),
    refetchInterval: (query) => (activeJobStatuses.has(query.state.data?.status) ? 1_000 : false),
  });

  const createMutation = useMutation({
    mutationFn: ({ nextTitle, nextPrompt }) =>
      request("/api/projects", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: { title: nextTitle || undefined, prompt: nextPrompt },
      }),
    onSuccess: async (result) => {
      setLatestSubmission(result);
      setTitle("");
      setPrompt("");
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ["projects"] }),
  });

  const projects = projectsQuery.data?.projects ?? [];
  const totalJobs = projects.reduce(
    (count, project) => count + (project.generationJobs?.length ?? 0),
    0,
  );
  const activeJobs = projects.reduce(
    (count, project) =>
      count +
      (project.generationJobs ?? []).filter((job) => activeJobStatuses.has(job.status)).length,
    0,
  );
  const selectedJob = activeJobQuery.data ?? latestSubmission?.job;

  function submitProject(event) {
    event.preventDefault();
    if (!prompt.trim()) return;
    createMutation.mutate({ nextTitle: title.trim(), nextPrompt: prompt.trim() });
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-zinc-100">
      <Sidebar />
      <div className="lg:pl-[252px]">
        <header className="sticky top-0 z-10 flex h-[76px] items-center justify-between border-b border-white/[0.06] bg-[#090b10]/85 px-5 backdrop-blur-xl sm:px-8 xl:px-10">
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 text-xs text-zinc-600 sm:flex">
              <span>Workspace</span>
              <span className="text-zinc-800">/</span>
              <span className="text-zinc-300">Overview</span>
            </div>
            <div className="flex items-center gap-2 text-sm font-medium sm:hidden">
              <Clapperboard size={17} className="text-violet-400" /> shorts.studio
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <HealthPill />
            <div className="hidden h-5 w-px bg-white/[0.08] sm:block" />
            <span className="hidden text-[10px] text-zinc-600 md:inline">AI script generation</span>
            {getToken && <UserButton />}
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-5 pb-12 pt-8 sm:px-8 sm:pt-10 xl:px-10">
          <section className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <div className="eyebrow">
                <span className="size-1.5 rounded-full bg-violet-400" /> YOUR CREATOR WORKSPACE
              </div>
              <h1 className="mt-3 text-[28px] font-semibold tracking-[-0.055em] text-white sm:text-[34px]">
                Start with an idea <span className="wave">✳</span>
              </h1>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-zinc-500">
                Create a project, generate a voiceover-ready script, and review it before moving on
                to production.
              </p>
            </div>
          </section>

          <section className="mt-8 grid gap-3 sm:grid-cols-3">
            <StatCard
              label="Projects"
              value={projects.length}
              note="Owned by your account"
              icon={FolderOpen}
            />
            <StatCard
              label="Background jobs"
              value={totalJobs}
              note="Persisted in PostgreSQL"
              icon={Activity}
            />
            <StatCard
              label="In progress"
              value={activeJobs}
              note="Processed asynchronously"
              icon={Clock3}
            />
          </section>

          <section className="mt-8 grid items-start gap-5 xl:grid-cols-[1.05fr_0.95fr]">
            <div className="panel rounded-2xl border border-white/[0.065] bg-[#101219]">
              <div className="border-b border-white/[0.055] px-5 py-4 sm:px-6">
                <h2 className="text-sm font-semibold text-zinc-100">Create a project</h2>
                <p className="mt-1 text-[11px] text-zinc-600">
                  Save a topic as a project, then open it to create a script.
                </p>
              </div>
              <form onSubmit={submitProject} className="space-y-4 p-5 sm:p-6">
                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-400">
                    Project title <span className="font-normal text-zinc-700">· optional</span>
                  </span>
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={100}
                    minLength={2}
                    placeholder="e.g. Space facts"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0b0d13] px-3.5 py-3 text-sm text-zinc-100 outline-none transition focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10 placeholder:text-zinc-700"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-400">
                    Topic or prompt
                  </span>
                  <textarea
                    required
                    minLength={8}
                    maxLength={2_000}
                    rows={5}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder="Describe the Short you want to make. No AI generation will occur in this phase."
                    className="w-full resize-y rounded-xl border border-white/[0.08] bg-[#0b0d13] px-3.5 py-3 text-sm leading-relaxed text-zinc-100 outline-none transition focus:border-violet-400/50 focus:ring-2 focus:ring-violet-400/10 placeholder:text-zinc-700"
                  />
                  <span className="mt-1 block text-right text-[10px] text-zinc-700">
                    {prompt.length}/2,000
                  </span>
                </label>
                {createMutation.isError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-400/15 bg-rose-400/[0.06] px-3.5 py-3 text-xs leading-relaxed text-rose-200"
                  >
                    {createMutation.error.message}
                  </div>
                )}
                <Button
                  type="submit"
                  disabled={createMutation.isPending || prompt.trim().length < 8}
                  className="h-11 w-full sm:w-auto"
                >
                  {createMutation.isPending ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Plus size={16} />
                  )}
                  {createMutation.isPending ? "Submitting project…" : "Create project"}
                </Button>
                <p className="text-[10px] leading-relaxed text-zinc-700">
                  Project setup runs an infrastructure check. Script generation is a separate
                  asynchronous job.
                </p>
              </form>
            </div>

            <div className="space-y-5">
              <div className="panel rounded-2xl border border-white/[0.065] bg-[#101219]">
                <div className="flex items-center justify-between border-b border-white/[0.055] px-5 py-4 sm:px-6">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Latest job status</h2>
                    <p className="mt-1 text-[11px] text-zinc-600">Live status from the API</p>
                  </div>
                  {selectedJob && <StatusBadge status={selectedJob.status} />}
                </div>
                <div className="p-5 sm:p-6">
                  {selectedJob ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-zinc-500">Job ID</span>
                        <code className="truncate text-[10px] text-zinc-400">{selectedJob.id}</code>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-zinc-500">Stage</span>
                        <span className="text-zinc-300">
                          {selectedJob.currentStage ?? "queued"}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-violet-400 transition-all"
                          style={{
                            width: `${Math.max(0, Math.min(100, selectedJob.progress ?? 0))}%`,
                          }}
                        />
                      </div>
                      {selectedJob.errorMessage && (
                        <p role="alert" className="text-xs leading-relaxed text-rose-300">
                          {selectedJob.errorMessage}
                        </p>
                      )}
                      {selectedJob.result?.message && (
                        <p className="rounded-xl border border-emerald-400/10 bg-emerald-400/[0.04] p-3 text-[11px] leading-relaxed text-emerald-200">
                          {selectedJob.result.message}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex min-h-[110px] flex-col items-center justify-center text-center">
                      <div className="flex size-10 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.025] text-zinc-600">
                        <Clock3 size={17} />
                      </div>
                      <p className="mt-3 text-xs text-zinc-500">
                        Submit a project to see its job status.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="panel overflow-hidden rounded-2xl border border-white/[0.065] bg-[#101219]">
                <div className="flex items-center justify-between border-b border-white/[0.055] px-5 py-4 sm:px-6">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Your projects</h2>
                    <p className="mt-1 text-[11px] text-zinc-600">
                      Persisted and scoped to your account
                    </p>
                  </div>
                  <FolderOpen size={16} className="text-zinc-600" />
                </div>
                {projectsQuery.isLoading ? (
                  <div className="p-6 text-xs text-zinc-500">Loading projects…</div>
                ) : projectsQuery.isError ? (
                  <div role="alert" className="p-6 text-xs text-rose-300">
                    {projectsQuery.error.message}
                  </div>
                ) : projects.length === 0 ? (
                  <div className="flex min-h-[130px] flex-col items-center justify-center px-6 text-center">
                    <p className="text-xs text-zinc-400">No projects yet</p>
                    <p className="mt-1 text-[10px] text-zinc-700">
                      Your first project will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.045]">
                    {projects.map((project) => {
                      const job = project.generationJobs?.[0];
                      return (
                        <article
                          key={project.id}
                          className="flex items-start gap-3 px-5 py-4 sm:px-6"
                        >
                          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/10 bg-violet-400/[0.05] text-violet-300">
                            <FolderOpen size={15} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-xs font-medium text-zinc-200">
                              {project.title}
                            </h3>
                            <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-zinc-600">
                              {project.prompt}
                            </p>
                            {job && (
                              <div className="mt-2 flex items-center gap-2">
                                <StatusBadge status={job.status} />
                                {job.result?.kind === "infrastructure-check" && (
                                  <span className="text-[9px] text-zinc-600">
                                    Infrastructure check
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="mt-3 flex flex-wrap gap-2">
                              <Link
                                to={`/projects/${project.id}/scripts/new`}
                                className="rounded-lg bg-violet-500/15 px-3 py-1.5 text-[10px] font-medium text-violet-200 transition hover:bg-violet-500/25"
                              >
                                Generate script
                              </Link>
                              <Link
                                to={`/projects/${project.id}/scripts`}
                                className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-[10px] font-medium text-zinc-400 transition hover:bg-white/[0.04]"
                              >
                                Script history
                              </Link>
                            </div>
                          </div>
                          <span className="mt-1 shrink-0 text-[9px] text-zinc-700">
                            {new Date(project.createdAt).toLocaleDateString()}
                          </span>
                        </article>
                      );
                    })}
                  </div>
                )}
                {projectsQuery.isError && (
                  <div className="border-t border-white/[0.055] px-5 py-3 text-[10px] text-zinc-600">
                    Check API, PostgreSQL, Redis, and authentication settings.
                  </div>
                )}
              </div>
            </div>
          </section>

          <footer className="mt-8 flex flex-col justify-between gap-2 border-t border-white/[0.05] pt-4 text-[10px] text-zinc-700 sm:flex-row sm:items-center">
            <span>Phase 1 · Project and queue infrastructure</span>
            <span className="flex items-center gap-1.5">
              <Sparkles size={11} /> AI generation is intentionally not implemented.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function ClerkSignInScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090b10] px-5 text-center text-zinc-100">
      <div className="max-w-md rounded-3xl border border-white/[0.08] bg-[#101219] p-9">
        <div className="brand-mark mx-auto">
          <Clapperboard size={18} />
        </div>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Your creator workspace</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">
          Sign in or create an account to continue to Shorts Studio.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <SignInButton mode="modal">
            <button className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.05]">
              Sign in
            </button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button className="rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-400">
              Create account
            </button>
          </SignUpButton>
        </div>
      </div>
    </div>
  );
}

function ClerkProtectedPage({ component: Page }) {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  if (!isLoaded)
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090b10] text-sm text-zinc-500">
        Loading your account…
      </div>
    );
  if (!isSignedIn) return <ClerkSignInScreen />;
  return <Page getToken={getToken} />;
}

export function ProtectedPage({ component: Page }) {
  if (!import.meta.env.VITE_CLERK_PUBLISHABLE_KEY) return <Page />;
  return <ClerkProtectedPage component={Page} />;
}

export function ProtectedDashboardRoute() {
  return <ProtectedPage component={DashboardContent} />;
}
