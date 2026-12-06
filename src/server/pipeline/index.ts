import "server-only";
import type { PipelineStage } from "@/server/runs/context";
import { answersStage } from "./answers";
import { extractStage } from "./extract";
import { groupStage } from "./group";
import { mentionsStage } from "./mentions";

/** The run's stages in order. Later slices append evidence, judge, outcomes. */
export const DEFAULT_STAGES: readonly PipelineStage[] = [answersStage, mentionsStage, extractStage, groupStage];
