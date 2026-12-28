import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Download, FilePenLine, LoaderCircle, TriangleAlert } from "lucide-react";
import { StudioHeader, GenerateButton } from "../components/studio.jsx";
import { useAuthorizedObjectUrl, useGenerateShort } from "../hooks/useShort.js";
import { apiRequest } from "../services/api.js";

const stages = {
  "topic-selection": "Picking a topic and writing your prompt",
  "script-generation": "Writing the script",
  "script-validation": "Checking the script",
  "media-prepare": "Preparing scenes",
  "tts-audio": "Creating the voiceover",
  "ai-animation": "Animating scenes",
  subtitles: "Finishing the scenes",
  "video-render": "Rendering your video",
};

function VideoResult({ job, getToken }) {
  const { scriptId, videoId, width, height, durationMs } = job.result;
  const { url, error } = useAuthorizedObjectUrl(
    "/api/scripts/" + scriptId + "/videos/" + videoId + "/content",
    getToken,
  );
  return (
    <div className="video-result">
      <div className="video-preview">
        {error ? (
          <p role="alert">{error}</p>
        ) : url ? (
          <video controls src={url} playsInline />
        ) : (
          <LoaderCircle className="animate-spin" aria-label="Loading video" />
        )}
      </div>
      <div>
        <span className="ready project-status">
          <Check size={16} /> Video ready
        </span>
        <h1>{job.generatedScript?.title ?? job.project.title}</h1>
        <p>
          {Math.round(durationMs / 1000)} sec · {width} × {height} · MP4
        </p>
        {job.result.missingShots?.length > 0 && (
          <p>Some alternate shots had no suitable match. Those scenes use their primary shot.</p>
        )}
        {job.result.fallbackScenes?.length > 0 && (
          <p>
            Stock was unavailable for scenes {job.result.fallbackScenes.join(", ")}. Those scenes
            use illustrations.
          </p>
        )}
        {job.generatedScript?.originalPrompt && (
          <details>
            <summary className="text-sm font-semibold text-violet-700">Topic and prompt</summary>
            <p>
              <strong>{job.project.title}</strong>
            </p>
            <p>{job.generatedScript.originalPrompt}</p>
          </details>
        )}
        <div className="result-actions">
          {url && (
            <a href={url} download={"short-" + videoId + ".mp4"} className="generate-btn">
              <Download size={17} />
              Download MP4
            </a>
          )}
          <Link className="composer-option" to={"/scripts/" + scriptId}>
            <FilePenLine size={17} />
            View script
          </Link>
        </div>
        <p>This video hasn’t been published. Check the facts before sharing.</p>
      </div>
    </div>
  );
}

export function ShortPage({ getToken }) {
  const { jobId } = useParams();
  const generate = useGenerateShort(getToken);
  const query = useQuery({
    queryKey: ["generation-job", jobId],
    queryFn: async () =>
      (await apiRequest("/api/generation-jobs/" + jobId, { token: await getToken?.() })).job,
    refetchInterval: (q) => (["QUEUED", "ACTIVE"].includes(q.state.data?.status) ? 1800 : false),
  });
  const job = query.data;
  const complete = job?.status === "COMPLETED";
  const failed = ["FAILED", "CANCELLED"].includes(job?.status);
  const scriptId =
    job?.result?.scriptId ?? job?.generatedScript?.id ?? job?.videos?.[0]?.generatedScriptId;
  if (complete && scriptId && !job.result?.videoId)
    return <Navigate to={"/scripts/" + scriptId} replace />;
  if (complete && !job.result?.videoId)
    return <Navigate to={"/projects/" + job.project.id + "/scripts"} replace />;
  const heading = query.isError
    ? "Couldn’t load progress"
    : failed
      ? "Generation stopped"
      : job?.status === "QUEUED"
        ? "Waiting to start"
        : (stages[job?.currentStage] ?? "Getting started");
  return (
    <>
      <StudioHeader getToken={getToken} />
      <main className="studio-wrap result-page">
        <Link className="text-link" to="/projects">
          <ArrowLeft size={16} />
          My projects
        </Link>
        <div className="result-sky">
          {complete ? (
            <VideoResult job={job} getToken={getToken} />
          ) : (
            <section className="job-card" aria-live="polite">
              {failed || query.isError ? (
                <TriangleAlert size={32} />
              ) : (
                <LoaderCircle className="animate-spin" size={32} />
              )}
              <h1>{heading}</h1>
              {query.isError ? (
                <>
                  <p>{query.error.message}</p>
                  <button className="text-link" onClick={() => query.refetch()}>
                    Check again
                  </button>
                </>
              ) : failed ? (
                <>
                  <p role="alert">{job.errorMessage || "Please try again."}</p>
                  {generate.isError && <p role="alert">{generate.error.message}</p>}
                  <div className="result-actions">
                    {scriptId ? (
                      <>
                        <GenerateButton
                          pending={generate.isPending}
                          onClick={() => generate.mutate({ scriptId })}
                        />
                        <Link to={"/scripts/" + scriptId} className="text-link">
                          Review script
                        </Link>
                      </>
                    ) : (
                      <Link
                        className="generate-btn"
                        to={"/projects/" + job.project.id + "/scripts/new"}
                      >
                        Try a new script
                      </Link>
                    )}
                  </div>
                </>
              ) : (
                job && (
                  <>
                    <p>
                      {job.currentStage === "topic-selection"
                        ? "AI is choosing an idea for your Short."
                        : (job.generatedScript?.title ?? job.project.title)}
                    </p>
                    {job.result?.kind === "video-idea" && <p>{job.result.prompt}</p>}
                    <div className="job-progress">
                      <progress aria-label="Generation progress" max="100" value={job.progress} />
                      <strong>{job.progress}%</strong>
                    </div>
                    <p>
                      You can leave this page. Find your work in{" "}
                      <Link to="/projects" className="text-link">
                        My projects
                      </Link>{" "}
                      at any time.
                    </p>
                  </>
                )
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}
