"use client";
import { createContext, useContext } from "react";

export interface ProjectRun {
  projectId: string;
  /** The queued or running run, if any. */
  activeRunId: string | null;
  /** Bumps each time a run ends, so tab screens refetch their one API call. */
  resultsVersion: number;
  runNow: () => void;
  starting: boolean;
}

export const ProjectRunContext = createContext<ProjectRun | null>(null);

export function useProjectRun(): ProjectRun {
  const ctx = useContext(ProjectRunContext);
  if (!ctx) throw new Error("useProjectRun must be used inside ProjectShell");
  return ctx;
}
