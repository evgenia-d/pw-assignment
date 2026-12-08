import { describe, expect, it } from "vitest";
import { statesValue, valueKey } from "./values";

describe("valueKey", () => {
  it("ignores case, spacing and trailing punctuation", () => {
    expect(valueKey("  $10  Per User. ")).toBe(valueKey("$10 per user"));
  });

  it("drops a leading hedge, which is a qualifier, not part of the value", () => {
    expect(valueKey("around $8")).toBe(valueKey("$8"));
    expect(valueKey("~$8")).toBe(valueKey("$8"));
  });

  it("keeps different numbers apart", () => {
    expect(valueKey("$8")).not.toBe(valueKey("$10"));
  });
});

describe("statesValue", () => {
  it("finds the value as a whole token, ignoring case and hedges", () => {
    expect(statesValue("Linear Basic costs $8/user.", "around $8")).toBe(true);
    expect(statesValue("Linear is SOC 2 Type II certified.", "soc 2 type ii")).toBe(true);
  });

  it("doesn't find $8 inside $80 or 2 inside 250", () => {
    expect(statesValue("Linear Basic costs $80.", "$8")).toBe(false);
    expect(statesValue("Capped at 250 issues.", "2")).toBe(false);
  });
});
