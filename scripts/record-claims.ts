/**
 * Records real extraction and grouping outputs over the recorded answers in fixtures/answers/ into
 * fixtures/extraction/<provider>/ and fixtures/grouping/ (model id + date in each file). Fixtures are
 * written only by this script, never by hand. One attempt per call, no retries. Cost ≈ $0.10–0.20.
 * Run: npx tsx --conditions=react-server --env-file=.env.local scripts/record-claims.ts
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { recordedAnswerSchema } from "@/contract/answer";
import { extractionOutputSchema } from "@/contract/llm/extraction";
import { type GroupingInputClaim, groupingOutputSchema } from "@/contract/llm/grouping";
import type { RecordedCheck } from "@/contract/llm/recorded";
import { deriveAliases } from "@/domain/aliases";
import { type VerifiedClaim, verifyClaims } from "@/domain/claims";
import { guardGroups } from "@/domain/grouping-guard";
import { mentionsEntity } from "@/domain/mentions";
import { toPlainText } from "@/domain/plain-text";
import type { Provider } from "@/domain/runs";
import { modelsFor } from "@/server/config/models";
import { parseSeedConfig } from "@/server/db/seed";
import { env } from "@/server/env";
import { createAnthropicCheckLlm } from "@/server/llm/check-model";
import { extractRequest } from "@/server/llm/prompts/extract";
import { groupRequest } from "@/server/llm/prompts/group";
import { RESPONSE_PARSERS } from "@/server/providers/parsers";
import { callCost, costLabel } from "@/server/usage";

const SCRIPT = "scripts/record-claims.ts";
const ANSWERS = "fixtures/answers";
const TIMEOUT_MS = 180_000;
const recordedAt = new Date().toISOString();
const models = modelsFor("dev");
const llm = createAnthropicCheckLlm(env.ANTHROPIC_API_KEY);
const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));
const brand = config.project.name;
const aliases = deriveAliases({ name: brand, domain: config.project.domain });
const secrets = [env.ANTHROPIC_API_KEY, env.OPENAI_API_KEY, env.PERPLEXITY_API_KEY].filter((k): k is string => !!k);

function write(file: string, record: RecordedCheck): void {
  const json = JSON.stringify(record, null, 2);
  if (secrets.some((s) => json.includes(s))) throw new Error("a key appeared in the output; not writing");
  writeFileSync(file, `${json}\n`);
}

interface Answer {
  provider: Provider;
  file: string;
  question: string;
  plainText: string;
}

const answers: Answer[] = readdirSync(ANSWERS, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) =>
    readdirSync(join(ANSWERS, d.name))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((f) => {
        const fixture = recordedAnswerSchema.parse(JSON.parse(readFileSync(join(ANSWERS, d.name, f), "utf8")));
        const parsed = RESPONSE_PARSERS[fixture.recorded.provider](fixture.response);
        return { provider: fixture.recorded.provider, file: join(ANSWERS, d.name, f), question: fixture.recorded.prompt, plainText: toPlainText(parsed.text) };
      }),
  )
  .filter((a) => mentionsEntity(a.plainText, aliases));

const allClaims: (VerifiedClaim & { source: string })[] = [];
await Promise.all(
  answers.map(async (a) => {
    const request = extractRequest(models.extract, brand, { question: a.question, plainText: a.plainText });
    try {
      const { value, usage } = await llm.generate(request, AbortSignal.timeout(TIMEOUT_MS));
      const dir = join("fixtures/extraction", a.provider);
      mkdirSync(dir, { recursive: true });
      write(join(dir, basename(a.file)), { recorded: { ...models.extract, recordedAt, script: SCRIPT, source: a.file }, output: value, usage });
      const parsed = extractionOutputSchema.safeParse(value);
      if (!parsed.success) {
        console.error(`${a.file}: output doesn't match the schema`);
        return;
      }
      const verified = verifyClaims(a, parsed.data.claims, aliases);
      allClaims.push(...verified.claims.map((c) => ({ ...c, source: a.file })));
      console.log(`${a.file}: ${String(parsed.data.claims.length)} claims, ${String(verified.rejected)} rejected, ${String(verified.capped)} capped, ${costLabel(callCost("anthropic", models.extract.modelId, usage))}`);
    } catch (error) {
      console.error(`${a.file} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }),
);

// Grouping input in a fixed order (by answer file, then claim order) so the recording is reproducible.
allClaims.sort((x, y) => x.source.localeCompare(y.source));
const input: GroupingInputClaim[] = allClaims.map((c, i) => ({
  id: `c${String(i + 1)}`,
  text: c.text,
  subject: c.subject,
  attribute: c.attribute,
  value: c.value,
  polarity: c.polarity,
  qualifiers: c.qualifiers,
}));
const request = groupRequest(models.group, brand, input);
const { value, usage } = await llm.generate(request, AbortSignal.timeout(TIMEOUT_MS));
mkdirSync("fixtures/grouping", { recursive: true });
write("fixtures/grouping/run.json", { recorded: { ...models.group, recordedAt, script: SCRIPT, source: "fixtures/extraction" }, input, output: value, usage });
const parsed = groupingOutputSchema.safeParse(value);
if (!parsed.success) {
  console.error("grouping output doesn't match the schema");
} else {
  const guarded = guardGroups(parsed.data.groups, input.map((c) => ({ ...c, category: "other" as const })));
  console.log(`grouping: ${String(input.length)} claims → ${String(parsed.data.groups.length)} groups → ${String(guarded.length)} after the guard; ${String(usage.outputTokens)} output tokens, ${costLabel(callCost("anthropic", models.group.modelId, usage))}`);
}
