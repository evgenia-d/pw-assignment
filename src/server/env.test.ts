import { describe, expect, it } from "vitest";
import { configuredProviders, parseEnv } from "./env";

describe("parseEnv", () => {
  it("starts without any API key (the recorded run needs none)", () => {
    const env = parseEnv({});

    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(configuredProviders(env)).toEqual([]);
  });

  it("treats an empty key as not configured", () => {
    const env = parseEnv({ ANTHROPIC_API_KEY: "sk-ant-x", OPENAI_API_KEY: "", PERPLEXITY_API_KEY: "  " });

    expect(configuredProviders(env)).toEqual(["anthropic"]);
  });

  it("defaults to the dev model tier and the data/ database file", () => {
    const env = parseEnv({});

    expect(env.MODEL_TIER).toBe("dev");
    expect(env.DATABASE_PATH).toBe("data/promptwatch.db");
  });

  it("rejects an unknown model tier without echoing any key", () => {
    expect(() => parseEnv({ MODEL_TIER: "prod", ANTHROPIC_API_KEY: "sk-ant-secret" })).toThrow(/MODEL_TIER/);
    expect(() => parseEnv({ MODEL_TIER: "prod", ANTHROPIC_API_KEY: "sk-ant-secret" })).not.toThrow(/sk-ant-secret/);
  });
});
