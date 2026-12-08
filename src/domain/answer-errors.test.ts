import { describe, expect, it } from "vitest";
import { answerWarning, answerWarnings, copiedErrorMessage } from "./answer-errors";

describe("copiedErrorMessage", () => {
  it("replaces provider error text with the fixed message for the type", () => {
    expect(copiedErrorMessage("client", "401 invalid x-api-key sk-ant-****abcd")).toBe("Request refused");
  });

  it("keeps a warning list made of fixed messages", () => {
    expect(copiedErrorMessage("unreadable_body", "Couldn't read sources from the response; Answer cut off at the token limit")).toBe(
      "Couldn't read sources from the response; Answer cut off at the token limit",
    );
  });

  it("stores nothing for an answer without an error type", () => {
    expect(copiedErrorMessage(null, "leftover text")).toBeNull();
  });
});

describe("answerWarning", () => {
  it("stores nothing for a clean answer", () => {
    expect(answerWarning({ unreadable: false, truncated: false, searchFailed: false })).toEqual({ errorType: null, errorMessage: null });
  });

  it("types an unreadable body first and lists every warning in the message", () => {
    expect(answerWarning({ unreadable: true, truncated: true, searchFailed: false })).toEqual({
      errorType: "unreadable_body",
      errorMessage: "Couldn't read sources from the response; Answer cut off at the token limit",
    });
  });

  it("types a cut-off answer before a failed search", () => {
    expect(answerWarning({ unreadable: false, truncated: true, searchFailed: true })).toEqual({ errorType: "truncated", errorMessage: "Answer cut off at the token limit; Web search failed" });
  });
});

describe("answerWarnings", () => {
  it("reads back every warning a succeeded answer stored, in stored order", () => {
    const stored = answerWarning({ unreadable: true, truncated: true, searchFailed: false });
    expect(answerWarnings("succeeded", stored.errorType, stored.errorMessage)).toEqual(["unreadable_body", "truncated"]);
  });

  it("lists a warning once even if a stored message repeats it", () => {
    expect(answerWarnings("succeeded", "truncated", "Answer cut off at the token limit; Answer cut off at the token limit")).toEqual(["truncated"]);
  });

  it("has none for a failed answer", () => {
    expect(answerWarnings("failed", "timeout", "Timed out")).toEqual([]);
  });

  it("has none for a succeeded answer without a warning", () => {
    expect(answerWarnings("succeeded", null, null)).toEqual([]);
  });

  it("falls back to the stored type when the message isn't a list of fixed warnings", () => {
    expect(answerWarnings("succeeded", "truncated", "provider said something")).toEqual(["truncated"]);
  });
});
