import { describe, expect, it } from "vitest";
import { findKeyLike } from "./secrets";

describe("findKeyLike", () => {
  it("finds an Anthropic key", () => {
    expect(findKeyLike('{"h":"sk-ant-api03-AbCdEf0123456789ghIJklMNop"}')).toBe("sk-ant-api03…");
  });

  it("finds OpenAI project and legacy keys", () => {
    expect(findKeyLike("key sk-proj-Ab12Cd34Ef56Gh78Ij90KlMn")).toBe("sk-proj-Ab12…");
    expect(findKeyLike("sk-Ab12Cd34Ef56Gh78Ij90KlMn")).toBe("sk-Ab12Cd34E…");
  });

  it("finds a Perplexity key and a bearer token", () => {
    expect(findKeyLike("pplx-0123456789abcdef0123456789abcdef")).toBe("pplx-0123456…");
    expect(findKeyLike("Authorization: Bearer abcDEF0123456789ghiJKL")).toBe("Bearer abcDE…");
  });

  it("ignores words that only contain sk- or pplx-", () => {
    expect(findKeyLike("task-management-software-for-startups and risk-assessment-checklist-2026")).toBeNull();
    expect(findKeyLike("Linear's free plan includes unlimited members")).toBeNull();
  });

  it("ignores a key-shaped string without a digit (a long hyphenated slug)", () => {
    expect(findKeyLike("sk-something-very-long-and-hyphenated")).toBeNull();
  });

  it("finds a masked key fragment a provider error echoes", () => {
    expect(findKeyLike("Incorrect API key provided: sk-proj-****abcd")).toBe("sk-proj-****…");
  });

  it("finds an exact configured secret anywhere", () => {
    expect(findKeyLike("prefixMYSECRETVALUEsuffix", ["MYSECRETVALUE"])).toBe("a configured API key");
  });
});
