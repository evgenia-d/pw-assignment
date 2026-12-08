import { describe, expect, it } from "vitest";
import { type GroupableClaim, guardGroups, ungrouped } from "./grouping-guard";

function c(id: string, value: string, overrides: Partial<GroupableClaim> = {}): GroupableClaim {
  return { id, text: `Linear Basic costs ${value} per user per month.`, attribute: "Basic price", value, polarity: "affirms", category: "pricing", ...overrides };
}

describe("guardGroups", () => {
  it("splits a group whose claims state $8 and $10", () => {
    const claims = [c("a", "$10"), c("b", "$8"), c("d", "$10")];
    const groups = guardGroups([{ canonicalText: "Linear Basic costs $10 per user per month.", claimIds: ["a", "b", "d"] }], claims);
    expect(groups.map((g) => g.claimIds)).toEqual([["a", "d"], ["b"]]);
  });

  it("splits a group whose claims differ in polarity", () => {
    const claims = [c("a", "free plan"), c("b", "free plan", { polarity: "denies" })];
    const groups = guardGroups([{ canonicalText: "Linear has a free plan.", claimIds: ["a", "b"] }], claims);
    expect(groups.map((g) => g.claimIds)).toEqual([["a"], ["b"]]);
  });

  it("splits two 'yes' claims about different attributes", () => {
    const claims = [c("a", "yes", { attribute: "free plan" }), c("b", "yes", { attribute: "SAML SSO" })];
    const groups = guardGroups([{ canonicalText: "Linear has a free plan.", claimIds: ["a", "b"] }], claims);
    expect(groups.map((g) => g.claimIds)).toEqual([["a"], ["b"]]);
  });

  it("keeps 'yes' claims about the same attribute together, whatever its case or spacing", () => {
    const claims = [c("a", "yes", { attribute: "Free plan" }), c("b", "Yes", { attribute: "free  plan" })];
    expect(guardGroups([{ canonicalText: "Linear has a free plan.", claimIds: ["a", "b"] }], claims)).toHaveLength(1);
  });

  it("counts a value that repeats its attribute as 'yes' (the recorded run's two identical SOC 2 rows)", () => {
    const claims = [c("a", "yes", { attribute: "SOC 2 Type II compliance" }), c("b", "SOC 2 Type II", { attribute: "SOC 2 Type II compliance" })];
    expect(guardGroups([{ canonicalText: "Linear is SOC 2 Type II compliant.", claimIds: ["a", "b"] }], claims)).toHaveLength(1);
  });

  it("keeps a value that isn't a whole phrase of its attribute apart from 'yes'", () => {
    const claims = [c("a", "yes", { attribute: "SOC 2 Type II compliance" }), c("b", "SOC 2 Type I", { attribute: "SOC 2 Type II compliance" })];
    expect(guardGroups([{ canonicalText: "Linear is SOC 2 compliant.", claimIds: ["a", "b"] }], claims)).toHaveLength(2);
  });

  it("keeps two list items apart when the attribute names both", () => {
    const attribute = "GitHub and GitLab integrations";
    const claims = [c("a", "GitHub", { attribute }), c("b", "GitLab", { attribute })];
    expect(guardGroups([{ canonicalText: "Linear integrates with GitHub.", claimIds: ["a", "b"] }], claims)).toHaveLength(2);
  });

  it("keeps a value that is only part of its attribute apart from 'yes' ('SOC 2' under 'SOC 2 Type II compliance')", () => {
    const attribute = "SOC 2 Type II compliance";
    const claims = [c("a", "yes", { attribute }), c("b", "SOC 2", { attribute })];
    expect(guardGroups([{ canonicalText: "Linear is SOC 2 compliant.", claimIds: ["a", "b"] }], claims)).toHaveLength(2);
  });

  it("keeps $8 and $10 apart when the attribute names both", () => {
    const attribute = "Standard price change from $8 to $10";
    const claims = [c("a", "$8", { attribute }), c("b", "$10", { attribute })];
    expect(guardGroups([{ canonicalText: "Linear Standard rose to $10.", claimIds: ["a", "b"] }], claims)).toHaveLength(2);
  });

  it("keeps 'no' apart from 'yes' when the attribute contains the word no", () => {
    const attribute = "no-code workflow builder";
    const claims = [c("a", "yes", { attribute }), c("b", "no", { attribute })];
    expect(guardGroups([{ canonicalText: "Linear has a no-code workflow builder.", claimIds: ["a", "b"] }], claims)).toHaveLength(2);
  });

  it("ignores the attribute when the value isn't yes/no", () => {
    const claims = [c("a", "$10", { attribute: "Basic price" }), c("b", "$10", { attribute: "price per seat" })];
    expect(guardGroups([{ canonicalText: "Linear Basic costs $10.", claimIds: ["a", "b"] }], claims)).toHaveLength(1);
  });

  it("keeps 'around $8' and '$8' together", () => {
    const claims = [c("a", "$8"), c("b", "around $8")];
    const groups = guardGroups([{ canonicalText: "Linear Basic costs $8.", claimIds: ["a", "b"] }], claims);
    expect(groups).toEqual([{ canonicalText: "Linear Basic costs $8.", claimIds: ["a", "b"], category: "pricing" }]);
  });

  it("gives every part of a split group its first claim's text, never the model's canonical text", () => {
    const claims = [c("a", "$10"), c("b", "$8")];
    const groups = guardGroups([{ canonicalText: "Linear Basic costs $10.", claimIds: ["a", "b"] }], claims);
    expect(groups.map((g) => g.canonicalText)).toEqual([claims[0]?.text, claims[1]?.text]);
  });

  it("puts a claim the model left out in its own group", () => {
    const claims = [c("a", "$10"), c("b", "$16", { text: "Linear Business costs $16." })];
    const groups = guardGroups([{ canonicalText: "Basic is $10.", claimIds: ["a"] }], claims);
    expect(groups).toEqual([
      { canonicalText: claims[0]?.text, claimIds: ["a"], category: "pricing" },
      { canonicalText: "Linear Business costs $16.", claimIds: ["b"], category: "pricing" },
    ]);
  });

  it("gives a one-claim group the claim's own text, never the model's rewrite (it can drop a condition)", () => {
    const text = "Linear's Business plan previously cost $14 per user per month, before rising to $16 in October 2025.";
    const groups = guardGroups([{ canonicalText: "Linear's Business plan previously cost $14 per user per month.", claimIds: ["a"] }], [c("a", "$14", { text })]);
    expect(groups[0]?.canonicalText).toBe(text);
  });

  it("keeps a claim the model put in two groups only in the first", () => {
    const claims = [c("a", "$10"), c("b", "$10")];
    const groups = guardGroups(
      [
        { canonicalText: "One", claimIds: ["a", "b"] },
        { canonicalText: "Two", claimIds: ["b"] },
      ],
      claims,
    );
    expect(groups.map((g) => g.claimIds)).toEqual([["a", "b"]]);
  });

  it("ignores ids that aren't claims and drops groups left empty", () => {
    const groups = guardGroups([{ canonicalText: "Ghost", claimIds: ["zzz"] }], [c("a", "$10")]);
    expect(groups.map((g) => g.claimIds)).toEqual([["a"]]);
  });

  it("replaces a canonical text that states a different value than the group's claims", () => {
    const claims = [c("a", "$8"), c("b", "$8")];
    const groups = guardGroups([{ canonicalText: "Linear Basic costs $10 per user per month.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe(claims[0]?.text);
  });

  it("keeps a canonical text that states the group's value", () => {
    const claims = [c("a", "250 issues"), c("b", "250 issues")];
    const groups = guardGroups([{ canonicalText: "Linear's Free plan is capped at 250 issues.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe("Linear's Free plan is capped at 250 issues.");
  });

  it("replaces a yes/no group's canonical text that names another feature", () => {
    const claims = [c("a", "yes", { attribute: "SAML SSO", text: "Linear supports SAML SSO." }), c("b", "yes", { attribute: "SAML SSO", text: "Linear offers SAML SSO on Enterprise." })];
    const groups = guardGroups([{ canonicalText: "Linear supports SCIM provisioning.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe("Linear supports SAML SSO.");
  });

  it("keeps a yes/no group's canonical text that names the group's attribute", () => {
    const claims = [c("a", "yes", { attribute: "SAML SSO" }), c("b", "yes", { attribute: "SAML SSO" })];
    const groups = guardGroups([{ canonicalText: "Linear supports SAML SSO.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe("Linear supports SAML SSO.");
  });

  it("replaces a canonical text that negates what the group's claims affirm", () => {
    const claims = [c("a", "$10"), c("b", "$10")];
    const groups = guardGroups([{ canonicalText: "Linear Basic doesn't cost $10 per user.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe(claims[0]?.text);
  });

  it("gives a group of denying claims its first claim's text, since a rewrite can drop the negation", () => {
    const claims = [c("a", "yes", { attribute: "free plan", polarity: "denies", text: "Linear has no free plan." }), c("b", "yes", { attribute: "free plan", polarity: "denies", text: "There is no free tier." })];
    const groups = guardGroups([{ canonicalText: "Linear has a free plan.", claimIds: ["a", "b"] }], claims);
    expect(groups[0]?.canonicalText).toBe("Linear has no free plan.");
  });

  it("takes the group's category from its first claim", () => {
    const claims = [c("a", "$10", { category: "plans_limits" }), c("b", "$10")];
    expect(guardGroups([{ canonicalText: "X", claimIds: ["a", "b"] }], claims)[0]?.category).toBe("plans_limits");
  });
});

describe("ungrouped", () => {
  it("puts every claim in its own group with its own text", () => {
    const claims = [c("a", "$10"), c("b", "$8")];
    expect(ungrouped(claims)).toEqual([
      { canonicalText: claims[0]?.text, claimIds: ["a"], category: "pricing" },
      { canonicalText: claims[1]?.text, claimIds: ["b"], category: "pricing" },
    ]);
  });
});
