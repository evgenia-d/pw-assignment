import "server-only";
import type { PipelineStage } from "@/server/runs/context";
import { answersStage } from "./answers";
import { mentionsStage } from "./mentions";

/** The run's stages in order. Later slices append extract, group, evidence, judge, outcomes. */
export const DEFAULT_STAGES: readonly PipelineStage[] = [answersStage, mentionsStage];
