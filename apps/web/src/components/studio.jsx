import { useRef } from "react";
import { NavLink, Link } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { CircleHelp, FolderOpen, WandSparkles, X, Sparkles, LoaderCircle } from "lucide-react";

export function StudioLogo() {
  return (
    <Link className="wordmark" to="/dashboard" aria-label="Shorts Studio home">
      <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="studio-color" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#a153ff" />
            <stop offset="1" stopColor="#5826ee" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="7"
          width="27"
          height="30"
          rx="8"
          transform="rotate(-12 2 7)"
          fill="#fe72aa"
        />
        <rect x="7" y="6" width="31" height="31" rx="9" fill="url(#studio-color)" />
        <path
          d="M18 15.8c0-1.2 1.3-1.9 2.3-1.3l9.1 5.7c1 .6 1 2 0 2.6l-9.1 5.7c-1 .6-2.3-.1-2.3-1.3z"
          fill="white"
        />
      </svg>
      <span>
        Shorts<span>Studio</span>
      </span>
    </Link>
  );
}

export function StudioDialog({ dialogRef, title, children }) {
  return (
    <dialog ref={dialogRef} className="studio-dialog" aria-label={title}>
      <div className="section-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close"
          onClick={() => dialogRef.current.close()}
        >
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function StudioHeader({ getToken }) {
  const help = useRef(null);
  return (
    <header className="studio-header">
      <div className="studio-wrap">
        <StudioLogo />
        <nav aria-label="Studio">
          <NavLink to="/dashboard">
            <WandSparkles size={17} />
            Create
          </NavLink>
          <NavLink to="/projects">
            <FolderOpen size={18} />
            My projects
          </NavLink>
        </nav>
        <div className="account-tools">
          <button
            type="button"
            className="icon-btn"
            onClick={() => help.current.showModal()}
            aria-label="How to use Shorts Studio"
          >
            <CircleHelp size={21} />
          </button>
          {getToken ? (
            <UserButton />
          ) : (
            <span className="user-avatar" title="Local workspace">
              S
            </span>
          )}
        </div>
      </div>
      <StudioDialog title="Making your first Short" dialogRef={help}>
        <p>Describe a topic and who it’s for, or choose a prompt to get started.</p>
        <p>
          Select <strong>Random video</strong> to let AI pick the topic and write the prompt. Leave
          the box empty or add a genre, mood or audience, like “a cozy mystery for teens”.
        </p>
        <p>
          Choose a length and tone. Select <strong>Generate video</strong> to write the script,
          narrate the scenes and render a vertical MP4.
        </p>
        <p>
          To edit before rendering, open video settings and turn on{" "}
          <strong>Review script first</strong>.
        </p>
        <p>
          You can leave the page and find your video in <strong>My projects</strong>. Nothing is
          published automatically.
        </p>
      </StudioDialog>
    </header>
  );
}

export function GenerateButton({ pending, disabled, reviewFirst = false, ...props }) {
  return (
    <button className="generate-btn" disabled={disabled || pending} {...props}>
      {pending ? <LoaderCircle size={18} className="animate-spin" /> : <Sparkles size={18} />}
      {pending ? "Starting…" : reviewFirst ? "Create script" : "Generate video"}
    </button>
  );
}
