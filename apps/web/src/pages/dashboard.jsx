import { useRef, useState } from "react";
import { useAuth, SignInButton, SignUpButton } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Clock3,
  Dices,
  FileText,
  FolderOpen,
  History,
  LoaderCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Theater,
  Video,
} from "lucide-react";
import { apiRequest } from "../services/api.js";
import { GenerateButton, StudioDialog, StudioHeader, StudioLogo } from "../components/studio.jsx";
import { useGenerateShort } from "../hooks/useShort.js";

const ideas = [
  [
    [
      "A day in space",
      "Take viewers through a day in the life of an astronaut, from a floating breakfast to sunset in orbit.",
    ],
    [
      "The power of waves",
      "Explain how a breeze on the open ocean becomes a giant wave crashing on the shore.",
    ],
    [
      "Secrets of the Stoics",
      "Share three Stoic habits for staying calm on a difficult day, with one practical example for each.",
    ],
    [
      "Spring in Japan",
      "Take a spring journey through Japan, from cherry blossoms in Kyoto to sunset over Mount Fuji.",
    ],
  ],
  [
    ["Beyond the spacesuit", "Explain how a spacesuit keeps astronauts safe on a spacewalk."],
    [
      "Why oceans glow",
      "Tell the story of a surfer who discovers glowing plankton in the waves at night.",
    ],
    [
      "Ancient life hacks",
      "Show how one ancient Greek idea about daily habits can help us focus today.",
    ],
    [
      "A walk through Kyoto",
      "Take viewers on a quiet morning walk past Kyoto’s lanterns, temples and cherry trees.",
    ],
  ],
  [
    [
      "Life in zero gravity",
      "Show what happens when astronauts try to drink water, exercise and sleep in orbit.",
    ],
    [
      "Inside a tsunami",
      "Explain how an underwater earthquake can push water across an entire ocean.",
    ],
    [
      "Think like Socrates",
      "Show how asking one more question can change your mind, using the Socratic method.",
    ],
    [
      "The story of sakura",
      "Explore why people in Japan gather under cherry trees every spring and what the blossoms represent.",
    ],
  ],
];

function Option({ label, icon: Icon, value, onChange, options }) {
  return (
    <label className="composer-option">
      <Icon size={16} />
      {value}
      <ChevronDown size={14} />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function CreateVideo({ getToken }) {
  const [prompt, setPrompt] = useState("");
  const [duration, setDuration] = useState("30 sec");
  const [tone, setTone] = useState("Educational");
  const [reviewFirst, setReviewFirst] = useState(false);
  const [visualMode, setVisualMode] = useState("storyboard");
  const [captions, setCaptions] = useState(true);
  const [validation, setValidation] = useState("");
  const [setIndex, changeSet] = useState(0);
  const field = useRef(null);
  const settings = useRef(null);
  const generate = useGenerateShort(getToken);
  function updateIdea(value) {
    setPrompt(value);
    setValidation("");
    if (generate.isError) generate.reset();
  }
  function submit(random = false) {
    if (generate.isPending) return;
    if (!random && prompt.trim().length < 8) {
      setValidation(
        "Enter at least 8 characters or choose " +
          (reviewFirst ? "Random script." : "Random video."),
      );
      field.current.focus();
      return;
    }
    setValidation("");
    generate.mutate({
      ...(random ? { random: true, preferences: prompt.trim() } : { prompt: prompt.trim() }),
      duration: parseInt(duration, 10),
      tone,
      reviewFirst,
      visualMode,
      captions: reviewFirst || captions,
    });
  }
  const error = validation || generate.error?.message;
  return (
    <>
      <section className="studio-hero">
        <h1>What will you create?</h1>
        <p>Turn your idea into a narrated video in one click.</p>
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={field}
            value={prompt}
            aria-label="Video description or optional genre and preferences for a random idea"
            placeholder="Describe your video. For a random idea, add a genre or leave this blank…"
            maxLength={2000}
            disabled={generate.isPending}
            onChange={(e) => updateIdea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey))
                e.currentTarget.form.requestSubmit();
            }}
          />
          {error && <div role="alert">{error}</div>}
          <div className="composer-bar">
            <div className="composer-options">
              <Option
                label="Target duration"
                icon={Clock3}
                value={duration}
                onChange={setDuration}
                options={["30 sec", "45 sec", "60 sec"]}
              />
              <Option
                label="Tone"
                icon={Theater}
                value={tone}
                onChange={setTone}
                options={[
                  "Educational",
                  "Entertaining",
                  "Storytelling",
                  "Documentary",
                  "Motivational",
                ]}
              />
              <button
                aria-label="Video settings"
                title="Video settings"
                className={"composer-option" + (reviewFirst || !captions ? " customized" : "")}
                type="button"
                onClick={() => settings.current.showModal()}
              >
                <SlidersHorizontal size={17} />
              </button>
            </div>
            <div className="composer-actions">
              <button
                type="button"
                className="random-btn"
                title="Let AI choose the topic and prompt. Leave the box empty for a complete surprise."
                disabled={generate.isPending}
                onClick={() => submit(true)}
              >
                <Dices size={18} aria-hidden="true" />
                {generate.isPending && generate.variables?.random
                  ? "Starting…"
                  : reviewFirst
                    ? "Random script"
                    : "Random video"}
              </button>
              <GenerateButton
                reviewFirst={reviewFirst}
                disabled={generate.isPending}
                pending={generate.isPending && !generate.variables?.random}
                type="submit"
              />
            </div>
          </div>
        </form>
        <StudioDialog title="Video settings" dialogRef={settings}>
          {!reviewFirst && (
            <label>
              <span>Visual style</span>
              <select value={visualMode} onChange={(event) => setVisualMode(event.target.value)}>
                <option value="storyboard">Storyboard</option>
                <option value="ai-animation">Canvas animation</option>
                <option value="script-driven">Stock media</option>
              </select>
            </label>
          )}
          <label>
            <span>
              Review script first<small>Stop after writing so you can edit each scene.</small>
            </span>
            <input
              type="checkbox"
              checked={reviewFirst}
              onChange={(e) => setReviewFirst(e.target.checked)}
            />
          </label>
          {!reviewFirst && (
            <label>
              <span>
                Include captions<small>Show the narration as text on the video.</small>
              </span>
              <input
                type="checkbox"
                checked={captions}
                onChange={(e) => setCaptions(e.target.checked)}
              />
            </label>
          )}
          <button className="generate-btn" onClick={() => settings.current.close()}>
            Done
          </button>
        </StudioDialog>
      </section>
      <section className="studio-section ideas">
        <div className="section-title">
          <h2>Get inspired</h2>
          <button className="text-link" onClick={() => changeSet((setIndex + 1) % ideas.length)}>
            <RefreshCw size={15} />
            Shuffle ideas
          </button>
        </div>
        <div className="idea-grid">
          {ideas[setIndex].map(([title, idea], index) => (
            <button
              key={title}
              disabled={generate.isPending}
              type="button"
              className="idea-card"
              onClick={() => {
                updateIdea(idea);
                field.current.focus({ preventScroll: true });
                field.current.scrollIntoView({ block: "nearest" });
              }}
            >
              <span className={"art art-" + index} />
              <span className="idea-title">
                {title}
                <ArrowUpRight size={18} />
              </span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

const isRunning = (job) => ["ACTIVE", "QUEUED"].includes(job?.status);

function ProjectRow({ project }) {
  const job = project.generationJobs[0];
  const video = project.videos[0];
  const script = project.generatedScripts[0];
  const rendering = job && video && video.generationJobId === job.id;
  const busy = isRunning(job);
  const ready = rendering && video.status === "COMPLETED";
  const failed = job?.status === "FAILED";
  const history = "/projects/" + project.id + "/scripts";
  const link =
    rendering || (busy && !script)
      ? "/create/" + job.id
      : script
        ? "/scripts/" + script.id
        : history;
  const label = busy
    ? "Creating " + job.progress + "%"
    : failed
      ? "Failed"
      : ready
        ? "Video ready"
        : script?.status === "APPROVED"
          ? "Approved"
          : script
            ? "Draft"
            : "Project";
  const Icon = busy ? LoaderCircle : ready ? Video : script ? FileText : FolderOpen;
  return (
    <article className="project-row">
      <Link className="project-main" to={link}>
        <span className={"project-type" + (ready ? " ready" : "")}>
          <Icon className={busy ? "animate-spin" : ""} size={21} />
        </span>
        <span className="project-meta">
          <strong>{script?.title || project.title}</strong>
          <small>
            {new Date(project.updatedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
            {script && " · " + script.totalDuration + " sec"}
          </small>
        </span>
        <span
          className={"project-status " + (ready ? "ready" : failed ? "failed" : busy ? "busy" : "")}
        >
          {label}
        </span>
      </Link>
      <Link
        to={history}
        aria-label={"Script history for " + project.title}
        title="Script history"
        className="icon-btn"
      >
        <History size={17} />
      </Link>
      <Link className="icon-btn" to={link} aria-label={"Open " + project.title}>
        <ChevronRight size={19} />
      </Link>
    </article>
  );
}

function Projects({ getToken, showAll }) {
  const [search, setSearch] = useState("");
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: async () =>
      (await apiRequest("/api/projects", { token: await getToken?.() })).projects,
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.some((project) => isRunning(project.generationJobs[0])) ? 3000 : false,
  });
  const items = projects.data ?? [];
  const list = showAll
    ? items.filter((item) =>
        [item.title, item.prompt, item.generatedScripts[0]?.title]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase().trim()),
      )
    : items.slice(0, 4);
  return (
    <section className="studio-section">
      <div className="section-title">
        {showAll ? <h1>My projects</h1> : <h2>Recent projects</h2>}
        {showAll ? (
          <Link className="generate-btn" to="/dashboard">
            New video <ArrowRight size={16} />
          </Link>
        ) : (
          <Link className="text-link" to="/projects">
            View all <ArrowRight size={16} />
          </Link>
        )}
      </div>
      {showAll && (
        <label className="project-search">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      <div className="project-list">
        {projects.isLoading ? (
          <p>Loading projects…</p>
        ) : projects.isError ? (
          <p role="alert">
            Couldn’t load projects.{" "}
            <button className="text-link" onClick={() => projects.refetch()}>
              Try again
            </button>
          </p>
        ) : !list.length ? (
          <p>
            {items.length ? "No matching projects." : "Your videos and drafts will appear here."}
          </p>
        ) : (
          list.map((project) => <ProjectRow key={project.id} project={project} />)
        )}
      </div>
    </section>
  );
}

function DashboardContent({ getToken }) {
  const showAll = useLocation().pathname === "/projects";
  return (
    <>
      <StudioHeader getToken={getToken} />
      <main className="studio-wrap studio-home">
        {!showAll && <CreateVideo getToken={getToken} />}
        <Projects key={String(showAll)} getToken={getToken} showAll={showAll} />
      </main>
    </>
  );
}

function ClerkSignInScreen() {
  return (
    <main className="studio-entry">
      <section className="studio-dialog">
        <StudioLogo />
        <p>Sign in to create videos and revisit your projects.</p>
        <div className="flex items-center gap-4">
          <SignInButton mode="modal">
            <button className="composer-option">Sign in</button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button className="generate-btn">Create account</button>
          </SignUpButton>
        </div>
      </section>
    </main>
  );
}

function ClerkProtectedPage({ component: Page }) {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  if (!isLoaded)
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-500">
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
