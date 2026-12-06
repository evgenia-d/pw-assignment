/** Links into a tab already filtered: built here so the URL keys and values match what the tab parses. */
import type { ShowFilter } from "@/domain/problem-cells";

/** Prompts tab URL keys: `?show=conflicting&q=jira&answer=<id>`. */
export const PROMPT_PARAMS = { show: "show", q: "q", answer: "answer" } as const;

export function promptsHref(projectId: string, show: ShowFilter): string {
  const base = `/projects/${projectId}/prompts`;
  return show === "all" ? base : `${base}?${new URLSearchParams({ [PROMPT_PARAMS.show]: show }).toString()}`;
}
