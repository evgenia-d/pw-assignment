import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb } from "@/server/db/client";
import { getProjectHeader } from "@/server/projects/projects";
import { ProjectShell } from "@/features/project-shell/project-shell";

/** Server-rendered header data for every tab; the shell refreshes it when a run ends or settings change. */
export default async function ProjectLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const header = getProjectHeader(getDb(), id);
  if (!header) notFound();
  return <ProjectShell header={header}>{children}</ProjectShell>;
}
