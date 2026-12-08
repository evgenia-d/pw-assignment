import { describe, expect, it } from "vitest";
import { answerWarning, copiedErrorMessage } from "./answer-errors";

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
