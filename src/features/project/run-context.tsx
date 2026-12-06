"use client";
import { createContext, useContext } from "react";

export interface ProjectRun {
  projectId: string;
  /** The queued or running run, if any. */
  activeRunId: string | null;
  /** Bumps each time a run ends, so tab screens refetch their one API call. */
  resultsVersion: number;
  runNow: () => void;
  /** Re-check claims: stages 3→7 on the shown run's stored answers (no answer-model calls). */
  recheck: () => void;
  /** A Run now or Re-check request is in flight. */
  starting: boolean;
}

export const ProjectRunContext = createContext<ProjectRun | null>(null);

export function useProjectRun(): ProjectRun {
  const ctx = useContext(ProjectRunContext);
  if (!ctx) throw new Error("useProjectRun must be used inside ProjectShell");
  return ctx;
}
