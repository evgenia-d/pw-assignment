import "server-only";
import type { PipelineStage } from "@/server/runs/context";
import { answersStage } from "./answers";

/** The run's stages in order. Later slices append mentions, extract, group, evidence, judge, outcomes. */
export const DEFAULT_STAGES: readonly PipelineStage[] = [answersStage];
