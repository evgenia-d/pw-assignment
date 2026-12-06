import "server-only";
import { DrizzleQueryError } from "drizzle-orm";

/** Structured log line. Never pass keys, prompts' raw responses or page bodies. */
export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

/**
 * A thrown error's message, safe to log. Drizzle wraps db errors as "Failed query: <sql> params: <values>",
 * and the values can hold answer text, so for those only the underlying SQLite message is kept.
 * Never store this on a row the client reads: rows get a fixed message instead.
 */
export function errorDetail(error: unknown): string {
  if (error instanceof DrizzleQueryError) return error.cause?.message ?? "Database query failed";
  return error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
}
