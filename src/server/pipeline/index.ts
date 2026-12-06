import "server-only";
import type { PipelineStage } from "@/server/runs/context";
import { answersStage } from "./answers";
import { evidenceStage } from "./evidence";
import { extractStage } from "./extract";
import { groupStage } from "./group";
import { mentionsStage } from "./mentions";

/** The run's stages in order. Later slices append judge, outcomes. */
export const DEFAULT_STAGES: readonly PipelineStage[] = [answersStage, mentionsStage, extractStage, groupStage, evidenceStage];
