/**
 * Records real judge outputs for the three Spike B claims against the 15 saved Linear pages
 * (fixtures/pages/linear/) into fixtures/judge/linear/ (model id + date in each file). Fixtures are
 * written only by this script, never by hand. The request is built by the same `judgeRequest` the
 * pipeline uses, with the pages numbered by the same `numberPages` as the judge stage. When a quote doesn't verify, the retry is recorded too (`<id>-retry.json`).
 * Calls run one after another so the own-page bundle is written to the prompt cache once and read after.
 * Cost ≈ $0.20–0.35.
 * Run: npx tsx --conditions=react-server --env-file=.env.local scripts/record-judge.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { judgeOutputSchema } from "@/contract/llm/judge";
import type { RecordedCheck } from "@/contract/llm/recorded";
import { snapshotFromPage } from "@/domain/evidence";
import { failedQuotes } from "@/domain/quotes";
import { normalizeUrl } from "@/domain/url";
import { modelsFor } from "@/server/config/models";
import { parseSeedConfig } from "@/server/db/seed";
import { env } from "@/server/env";
import { createAnthropicCheckLlm } from "@/server/llm/check-model";
import { type JudgeClaim, judgeRequest, judgeRetryRequest, numberPages } from "@/server/llm/prompts/judge";
import { callCost, costLabel } from "@/server/usage";

const SCRIPT = "scripts/record-judge.ts";
const PAGES = "fixtures/pages/linear";
const OUT = "fixtures/judge/linear";
const TIMEOUT_MS = 180_000;
const recordedAt = new Date().toISOString();
const model = modelsFor("dev").judge;
const llm = createAnthropicCheckLlm(env.ANTHROPIC_API_KEY);
const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));
const brand = config.project.name;
const secrets = [env.ANTHROPIC_API_KEY, env.OPENAI_API_KEY, env.PERPLEXITY_API_KEY].filter((k): k is string => !!k);

/**
 * Spike B: true, wrong, and absent from Linear's pages. Then two plan-list cases: a true claim that
 * /switch leaves out (omission is not a contradiction, Chrome-pass I1) and a retired plan name that the
 * /pricing plan table leaves out (a complete set contradicts, SPEC Edge cases, audit T-2).
 */
const JUDGE_FIXTURE_CLAIMS: { id: string; claim: JudgeClaim }[] = [
  { id: "basic-10", claim: { text: "Linear Basic costs $10 per user per month.", qualifiers: [] } },
  { id: "basic-8", claim: { text: "Linear Basic costs $8 per user per month.", qualifiers: [] } },
  { id: "founded-2019", claim: { text: "Linear was founded in 2019.", qualifiers: [] } },
  { id: "free-plan", claim: { text: "Linear has a free plan.", qualifiers: [] } },
  { id: "plus-plan", claim: { text: "Linear offers a Plus plan.", qualifiers: [] } },
];

const meta = JSON.parse(readFileSync(join(PAGES, "meta.json"), "utf8")) as { pages: { url: string; file: string; contentType: string; httpStatus: number }[] };
const readable: { url: string; text: string }[] = [];
for (const url of config.evidenceUrls) {
  const saved = meta.pages.find((p) => p.url === url);
  if (!saved) continue;
  const snapshot = snapshotFromPage({ ok: true, finalUrl: url, httpStatus: saved.httpStatus, contentType: saved.contentType, body: readFileSync(join(PAGES, saved.file), "utf8") }, recordedAt);
  if (snapshot.text !== null) readable.push({ url: normalizeUrl(url) ?? url, text: snapshot.text });
}
const ownPages = numberPages(readable, []).own;
console.log(`${String(ownPages.length)} readable own pages`);

function write(file: string, record: RecordedCheck): void {
  const json = JSON.stringify(record, null, 2);
  if (secrets.some((s) => json.includes(s))) throw new Error("a key appeared in the output; not writing");
  writeFileSync(file, `${json}\n`);
}

mkdirSync(OUT, { recursive: true });
const pageList = ownPages.map((p) => ({ id: p.id, url: p.url }));
for (const { id, claim } of JUDGE_FIXTURE_CLAIMS) {
  const recorded = { ...model, recordedAt, script: SCRIPT, source: PAGES };
  const { value, usage } = await llm.generate(judgeRequest(model, brand, claim, ownPages, []), AbortSignal.timeout(TIMEOUT_MS));
  write(join(OUT, `${id}.json`), { recorded, input: { claim, pages: pageList }, output: value, usage });
  const parsed = judgeOutputSchema.safeParse(value);
  if (!parsed.success) {
    console.error(`${id}: output doesn't match the schema`);
    continue;
  }
  const failed = failedQuotes(new Map(ownPages.map((p) => [p.id, p.text])), parsed.data.sources);
  const quotes = parsed.data.sources.reduce((n, s) => n + s.quotes.length, 0);
  console.log(`${id}: ${String(parsed.data.sources.length)} pages, ${String(quotes - failed.length)}/${String(quotes)} quotes verified; in ${String(usage.inputTokens)} (cache read ${String(usage.cacheReadTokens)}, write ${String(usage.cacheWriteTokens)}), out ${String(usage.outputTokens)}, ${costLabel(callCost("anthropic", model.modelId, usage))}`);
  if (failed.length === 0) continue;
  const retry = await llm.generate(judgeRetryRequest(model, brand, claim, ownPages, [], failed), AbortSignal.timeout(TIMEOUT_MS));
  write(join(OUT, `${id}-retry.json`), { recorded, input: { claim, pages: pageList, failed }, output: retry.value, usage: retry.usage });
  console.log(`${id}: retry recorded for ${String(failed.length)} failed quotes, ${costLabel(callCost("anthropic", model.modelId, retry.usage))}`);
}
