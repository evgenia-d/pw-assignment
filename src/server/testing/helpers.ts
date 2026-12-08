/** Test utilities: a migrated temp-file database with the Linear seed, and fake answer providers. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APICallError } from "ai";
import type { ProviderAnswer } from "@/contract/answer";
import { extractionOutputSchema } from "@/contract/llm/extraction";
import { groupingOutputSchema } from "@/contract/llm/grouping";
import { judgeOutputSchema } from "@/contract/llm/judge";
import type { TokenUsage } from "@/domain/cost";
import type { Provider } from "@/domain/runs";
import { type Db, migrateDatabase, openDatabase } from "@/server/db/client";
import { projects } from "@/server/db/schema";
import { parseSeedConfig, seedIfEmpty } from "@/server/db/seed";
import type { CheckLlm, CheckRequest } from "@/server/llm/check-model";
import { DEFAULT_STAGES } from "@/server/pipeline";
import type { AnswerProvider } from "@/server/providers";
import type { RunContext } from "@/server/runs/context";
import { testPageFetcher } from "./fetch-fakes";

export const NOW = "2026-12-05T12:00:00.000Z";

export interface TestDb {
  db: Db;
  projectId: string;
  close(): void;
}

export function seededTestDb(): TestDb {
  const dir = mkdtempSync(join(tmpdir(), "promptwatch-test-"));
  const db = openDatabase(join(dir, "test.db"));
  migrateDatabase(db);
  seedIfEmpty(db, parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8"))), NOW);
  const project = db.select({ id: projects.id }).from(projects).get();
  if (!project) throw new Error("seed failed");
  return {
    db,
    projectId: project.id,
    close() {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function answer(text: string, citations: string[] = [], searches: number | null = 1): ProviderAnswer {
  return {
    text,
    citations: citations.map((url) => ({ url, title: null, snippet: null })),
    usage: { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, searches },
    searchError: null,
    truncated: false,
    raw: { fake: true },
  };
}

export function httpError(statusCode: number, responseBody = "{}"): APICallError {
  return new APICallError({ message: `HTTP ${statusCode}`, url: "https://api.example/v1", requestBodyValues: {}, statusCode, responseBody });
}

type Reply = ProviderAnswer | Error;

/** A provider whose replies are scripted per prompt; a function reply sees the attempt number (0-based). */
export function fakeProvider(
  provider: Provider,
  reply: (prompt: string, attempt: number) => Reply,
  modelId = provider === "anthropic" ? "claude-haiku-5-5" : provider === "openai" ? "gpt-6-luna" : "perplexity/sonar",
): AnswerProvider & { calls: string[] } {
  const attempts = new Map<string, number>();
  const calls: string[] = [];
  return {
    provider,
    modelId,
    calls,
    ask(prompt) {
      calls.push(prompt);
      const n = attempts.get(prompt) ?? 0;
      attempts.set(prompt, n + 1);
      const r = reply(prompt, n);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    },
  };
}

export const CHECK_USAGE: TokenUsage = { inputTokens: 2_000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, searches: 0 };

/** Which check step a request is for, told apart by its output schema. */
export function stepOf(request: CheckRequest): "extract" | "group" | "judge" {
  if (request.schema === extractionOutputSchema) return "extract";
  if (request.schema === groupingOutputSchema) return "group";
  if (request.schema === judgeOutputSchema) return "judge";
  throw new Error("fakeCheckLlm: unknown request schema (add the new step here)");
}

type CheckReply = unknown;

const EMPTY_REPLY = { extract: { claims: [] }, group: { groups: [] }, judge: { sources: [] } } as const;

/**
 * A fact-check client whose replies are scripted; `reply` sees the request and the call number for that
 * step (0-based). Return an Error to make the call throw. Default: no claims, no groups, no quotes.
 */
export function fakeCheckLlm(
  reply: (request: CheckRequest, call: number) => CheckReply = (request) => EMPTY_REPLY[stepOf(request)],
): CheckLlm & { requests: CheckRequest[] } {
  const calls = { extract: 0, group: 0, judge: 0 };
  const requests: CheckRequest[] = [];
  return {
    requests,
    generate(request) {
      requests.push(request);
      const step = stepOf(request);
      const value = reply(request, calls[step]++);
      return value instanceof Error ? Promise.reject(value) : Promise.resolve({ value, usage: CHECK_USAGE });
    },
  };
}

export function testContext(db: Db, providers: AnswerProvider[], overrides: Partial<RunContext> = {}): RunContext {
  // A high-resolution clock like performance.now(), so a fractional latency reaching an INTEGER column fails the seed round trip.
  let ms = 0;
  return {
    db,
    providers,
    tier: "dev",
    checkLlm: fakeCheckLlm(),
    openPageFetcher: () => testPageFetcher().fetcher,
    now: () => NOW,
    clock: () => (ms += 1.37),
    sleep: () => Promise.resolve(),
    answerTimeoutMs: 1_000,
    stages: DEFAULT_STAGES,
    ...overrides,
  };
}
