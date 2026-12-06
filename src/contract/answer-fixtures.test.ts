import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Provider } from "@/domain/runs";
import { parseAnthropicResponse } from "@/server/providers/anthropic";
import { parseOpenAIResponse } from "@/server/providers/openai";
import { parsePerplexityResponse } from "@/server/providers/perplexity";
import { type ModelResponse, type ProviderAnswer, anthropicBodySchema, openaiBodySchema, providerAnswerSchema, recordedAnswerSchema } from "./answer";

const ROOT = "fixtures/answers";
const parsers: Record<Provider, (r: ModelResponse) => ProviderAnswer> = {
  anthropic: parseAnthropicResponse,
  openai: parseOpenAIResponse,
  perplexity: parsePerplexityResponse,
};

const files = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join(ROOT, d.name)).filter((f) => f.endsWith(".json")).map((f) => join(ROOT, d.name, f)));

describe("recorded answer fixtures", () => {
  it("exist", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)("%s parses and yields a valid provider answer", (file) => {
    const fixture = recordedAnswerSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const result = parsers[fixture.recorded.provider](fixture.response);
    expect(providerAnswerSchema.safeParse(result).success).toBe(true);
    expect(result.searchError).toBeNull();
  });

  it.each(files)("%s: the raw body matches its provider schema, and a search that ran yields citations", (file) => {
    const fixture = recordedAnswerSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const body = { anthropic: anthropicBodySchema, openai: openaiBodySchema, perplexity: undefined }[fixture.recorded.provider];
    if (body) expect(body.safeParse(fixture.response.body).success).toBe(true);
    const result = parsers[fixture.recorded.provider](fixture.response);
    if ((result.usage.searches ?? 0) > 0) expect(result.citations.length).toBeGreaterThan(0);
  });
});
