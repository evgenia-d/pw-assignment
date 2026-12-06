import { describe, expect, it } from "vitest";
import { buildAliases, deriveAliases } from "./aliases";

describe("deriveAliases", () => {
  it("derives a name alias and a domain alias", () => {
    expect(deriveAliases({ name: "Linear", domain: "linear.app" })).toEqual([
      { text: "Linear", kind: "name" },
      { text: "linear.app", kind: "domain" },
    ]);
  });

  it("lowercases the domain alias and drops a leading www.", () => {
    expect(deriveAliases({ name: "Monday", domain: "WWW.Monday.com" })).toContainEqual({ text: "monday.com", kind: "domain" });
  });

  it("has only a name alias when there is no domain", () => {
    expect(deriveAliases({ name: "GitHub Projects", domain: null })).toEqual([{ text: "GitHub Projects", kind: "name" }]);
  });

  it("keeps the name's case and trims surrounding spaces", () => {
    expect(deriveAliases({ name: "  Jira ", domain: null })).toEqual([{ text: "Jira", kind: "name" }]);
  });
});

describe("buildAliases", () => {
  it("adds other names as custom aliases after the derived ones", () => {
    expect(buildAliases({ name: "Linear", domain: "linear.app", otherNames: ["Linear App"] })).toEqual([
      { text: "Linear", kind: "name" },
      { text: "linear.app", kind: "domain" },
      { text: "Linear App", kind: "custom" },
    ]);
  });

  it("drops blank other names and ones that repeat an alias", () => {
    expect(buildAliases({ name: "Jira", domain: null, otherNames: [" ", "Jira", " Jira Software ", "Jira Software"] })).toEqual([
      { text: "Jira", kind: "name" },
      { text: "Jira Software", kind: "custom" },
    ]);
  });
});
