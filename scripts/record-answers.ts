/**
 * Records real dev-tier answers for the seed prompts into fixtures/answers/<provider>/ (model id + date in
 * each file). Fixtures are written only by this script, never by hand. One attempt per prompt, no retries.
 * Run: npx tsx --conditions=react-server --env-file=.env.local scripts/record-answers.ts [anthropic|openai|perplexity]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { modelsFor } from "@/server/config/models";
import { parseSeedConfig } from "@/server/db/seed";
import { env } from "@/server/env";
import { createAdapters } from "@/server/providers";
import type { ProviderAdapter } from "@/server/providers";
import { callCost, costLabel } from "@/server/usage";

const TIMEOUT_MS = 120_000;
const OUT = "fixtures/answers";
const recordedAt = new Date().toISOString();
const only = process.argv[2];
const prompts = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8"))).prompts;
const secrets = [env.ANTHROPIC_API_KEY, env.OPENAI_API_KEY, env.PERPLEXITY_API_KEY].filter((k): k is string => !!k);

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
}

async function record(adapter: ProviderAdapter): Promise<void> {
  const dir = join(OUT, adapter.provider);
  mkdirSync(dir, { recursive: true });
  for (const [i, prompt] of prompts.entries()) {
    const file = join(dir, `${String(i + 1).padStart(2, "0")}-${slug(prompt)}.json`);
    try {
      const response = await adapter.request(prompt, AbortSignal.timeout(TIMEOUT_MS));
      const json = JSON.stringify(
        { recorded: { provider: adapter.provider, modelId: adapter.modelId, recordedAt, prompt, script: "scripts/record-answers.ts" }, response },
        null,
        2,
      );
      if (secrets.some((s) => json.includes(s))) throw new Error("a key appeared in the response; not writing");
      writeFileSync(file, `${json}\n`);
      const parsed = adapter.parse(response);
      console.log(`${adapter.provider} ${file}: ${parsed.citations.length} citations, ${String(parsed.usage.searches)} searches, ${costLabel(callCost(adapter.provider, adapter.modelId, parsed.usage))}`);
    } catch (error) {
      console.error(`${adapter.provider} "${prompt}" failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

const adapters = createAdapters(env, modelsFor("dev")).filter((a) => !only || a.provider === only);
if (adapters.length === 0) console.error("No configured provider matches.");
await Promise.all(adapters.map(record));
