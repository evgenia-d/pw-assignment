import "server-only";
import type { PipelineStage } from "@/server/runs/context";
import { answersStage } from "./answers";
import { evidenceStage } from "./evidence";
import { extractStage } from "./extract";
import { groupStage } from "./group";
import { judgeStage } from "./judge";
import { mentionsStage } from "./mentions";
import { outcomesStage } from "./outcomes";

/** The run's stages in order (SPEC: answer → plainText/mentions → extract → group → evidence → judge → outcomes). */
export const DEFAULT_STAGES: readonly PipelineStage[] = [answersStage, mentionsStage, extractStage, groupStage, evidenceStage, judgeStage, outcomesStage];
