"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { useProjectRun } from "./run-context";

/**
 * A tab with no run to show yet. With no prompts, Run now would only fail ("Add at least one prompt"),
 * so it points to Prompts instead; while the first run is going, it says so.
 */
export function NoRunState({ title, waiting }: { title: string; waiting: string }) {
  const { projectId, promptCount, activeRunId, runNow, starting } = useProjectRun();
  if (activeRunId) return <EmptyState title={title} description={waiting} />;
  if (promptCount === 0) {
    return (
      <EmptyState
        title={title}
        description="Add the questions a buyer would ask first, then run them."
        action={
          <Button asChild>
            <Link href={`/projects/${projectId}/prompts`}>
              <Plus aria-hidden="true" />
              Add prompts
            </Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      title={title}
      action={
        <Button onClick={runNow} disabled={starting}>
          Run now
        </Button>
      }
    />
  );
}
