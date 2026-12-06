/**
 * A finished run on the seeded Linear project for the Prompts tab and answer overlay tests (hand-written).
 * Claude says Basic is $10 (Confirmed by the saved /pricing page); GPT says $8 (Conflicting), doesn't
 * mention Linear for the Jira/Monday prompt, and fails (HTTP 400) on the SOC 2 prompt. Every other
 * answer: "Linear has a free plan." (Inconclusive: the judge reads only prices).
 */
import type { Db } from "@/server/db/client";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";
import { groupByValue, judgeBasicPrice, lineClaims } from "./check-fakes";
import { answer, fakeCheckLlm, fakeProvider, httpError, stepOf, testContext } from "./helpers";

export const PRICE_PROMPT = "How much does Linear cost per user?";
export const JIRA_PROMPT = "Alternatives to Jira and Monday for software teams";
export const SOC2_PROMPT = "Is Linear SOC 2 compliant?";

export function scenarioContext(db: Db) {
  return testContext(
    db,
    [
      fakeProvider("anthropic", (p) => (p === PRICE_PROMPT ? answer("Linear Basic costs $10 per user per month.", ["https://linear.app/pricing", "https://reviews.example/linear"]) : answer("Linear has a free plan."))),
      fakeProvider("openai", (p) =>
        p === PRICE_PROMPT
          ? answer("Linear Basic costs $8 per user per month.\nLinear Basic costs $8 per user per month, billed monthly.", ["https://reviews.example/linear"])
          : p === JIRA_PROMPT
            ? answer("Jira and Monday are both popular.")
            : p === SOC2_PROMPT
              ? httpError(400)
              : answer("Linear has a free plan."),
      ),
    ],
    {
      checkLlm: fakeCheckLlm((request) => {
        const step = stepOf(request);
        return step === "extract" ? lineClaims(request) : step === "group" ? groupByValue(request) : judgeBasicPrice(request);
      }),
    },
  );
}

/** Runs the scenario to the end; returns the run id. */
export async function runScenario(db: Db, projectId: string): Promise<string> {
  const started = startRun(scenarioContext(db), projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return started.runId;
}
