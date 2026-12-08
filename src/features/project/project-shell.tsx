"use client";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import type { ProjectHeader as HeaderData } from "@/contract/project";
import { startRunResponseSchema } from "@/contract/run";
import { ApiError, requestJson } from "@/ui/api-client";
import { ProjectHeader, type ProjectTab } from "@/ui/project-header";
import { StaleBanner } from "@/ui/stale-banner";
import { useRunStatus } from "@/ui/use-run-status";
import { type ProjectRun, ProjectRunContext } from "./run-context";

function tabFromPath(pathname: string, projectId: string): ProjectTab {
  const rest = pathname.slice(`/projects/${projectId}`.length);
  if (rest.startsWith("/prompts")) return "prompts";
  if (rest.startsWith("/claims")) return "claims";
  if (rest.startsWith("/settings")) return "settings";
  return "overview";
}

/** Re-renders relative times ("4 min ago") every 30s. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(id);
    };
  }, []);
  return now;
}

/**
 * The project frame on every tab: header (Run now, stage counter), stale banner, and the run state
 * the tabs read. The header data is server-rendered by the layout; when a run ends, `router.refresh()`
 * re-reads it and `resultsVersion` makes the open tab refetch.
 */
export function ProjectShell({ header, children }: { header: HeaderData; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const now = useNow();
  const [activeRunId, setActiveRunId] = useState(header.activeRunId);
  const [resultsVersion, setResultsVersion] = useState(0);
  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  // A run started elsewhere (another tab) shows up after a refresh.
  useEffect(() => {
    if (header.activeRunId) setActiveRunId(header.activeRunId);
  }, [header.activeRunId]);

  const status = useRunStatus(activeRunId, () => {
    setActiveRunId(null);
    setRunError(null);
    setResultsVersion((v) => v + 1);
    router.refresh();
  });

  /** POSTs to start a run (Run now) or a re-check; the header then follows it like any run. */
  const start = useCallback(
    (path: "runs" | "recheck", failure: string) => {
      setStarting(true);
      setRunError(null);
      requestJson(`/api/projects/${header.id}/${path}`, startRunResponseSchema, { method: "POST", body: "{}" })
        .then(({ runId }) => {
          setActiveRunId(runId);
        })
        .catch((error: unknown) => {
          setRunError(error instanceof ApiError ? error.message : failure);
          // 409: a run is already going; pick it up from the server.
          if (error instanceof ApiError && error.status === 409) router.refresh();
        })
        .finally(() => {
          setStarting(false);
        });
    },
    [header.id, router],
  );
  const runNow = useCallback(() => {
    start("runs", "Couldn't start the run. Try again.");
  }, [start]);
  const recheck = useCallback(() => {
    start("recheck", "Couldn't start the re-check. Try again.");
  }, [start]);

  const ctx = useMemo<ProjectRun>(
    () => ({ projectId: header.id, promptCount: header.promptCount, activeRunId, runStatus: activeRunId ? status : null, resultsVersion, runNow, recheck, starting }),
    [header.id, header.promptCount, activeRunId, status, resultsVersion, runNow, recheck, starting],
  );

  return (
    <ProjectRunContext.Provider value={ctx}>
      <div className="min-h-screen">
        <ProjectHeader
          header={header}
          tab={tabFromPath(pathname, header.id)}
          running={activeRunId ? { status } : null}
          starting={starting}
          onRunNow={runNow}
          now={now}
        />
        <main className="mx-auto flex max-w-[1280px] flex-col gap-4 px-8 pb-12 pt-6">
          {runError ? (
            <p role="alert" className="rounded-[10px] bg-outcome-conflicting-bg px-4 py-3 text-sm text-outcome-conflicting">
              {runError}
            </p>
          ) : null}
          {header.stale && !activeRunId ? <StaleBanner onRunNow={runNow} disabled={starting} /> : null}
          {children}
        </main>
      </div>
    </ProjectRunContext.Provider>
  );
}
