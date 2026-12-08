import { describe, expect, it } from "vitest";
import type { RunStatusResponse } from "@/contract/run";
import { progress } from "./run-progress";

const status = (stage: RunStatusResponse["run"]["stage"], groups: RunStatusResponse["groups"] = null): RunStatusResponse => ({
  run: { id: "r", projectId: "p", trigger: "run", status: "running", stage, errorMessage: null, createdAt: "", startedAt: "", finishedAt: null },
  answers: { total: 24, byStatus: { queued: 8, running: 2, succeeded: 12, failed: 1, interrupted: 1 } },
  groups,
  cells: [],
});

describe("run progress", () => {
  it("counts finished answers while asking models", () => {
    expect(progress(status("answers"))).toEqual({ stage: "Asking models", label: "Asking models · 14/24", fraction: 14 / 24 });
  });

  it("counts checked claims while judging", () => {
    expect(progress(status("judge", { done: 5, total: 12 }))).toEqual({ stage: "Checking claims", label: "Checking claims · 5/12", fraction: 5 / 12 });
  });

  it("shows the stage alone when there is no count", () => {
    expect(progress(status("judge"))).toEqual({ stage: "Checking claims", label: "Checking claims", fraction: null });
    expect(progress(status("extract"))).toEqual({ stage: "Extracting claims", label: "Extracting claims", fraction: null });
  });
});
