import "server-only";
import { getDb } from "@/server/db/client";
import { log } from "@/server/log";
import { interruptUnfinishedRuns } from "./runner";

export function interruptOnStartup(): void {
  const interrupted = interruptUnfinishedRuns(getDb(), new Date().toISOString());
  if (interrupted > 0) log("warn", "runs.interrupted_on_startup", { count: interrupted });
}
