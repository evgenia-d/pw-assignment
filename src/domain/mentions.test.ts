import { describe, expect, it } from "vitest";
import type { Alias } from "./aliases";
import { brandMentioned, countMentions, entitiesNamedIn, findMentions, mentionsEntity } from "./mentions";

const linear: Alias[] = [
  { text: "Linear", kind: "name" },
  { text: "linear.app", kind: "domain" },
];
const githubProjects: Alias[] = [{ text: "GitHub Projects", kind: "name" }];
const monday: Alias[] = [
  { text: "Monday", kind: "name" },
  { text: "monday.com", kind: "domain" },
];

describe("entitiesNamedIn", () => {
  it("returns the ids of the entities a prompt names", () => {
    const entities = [
      { id: "linear", aliases: linear },
      { id: "gh", aliases: githubProjects },
      { id: "monday", aliases: monday },
    ];
    expect(entitiesNamedIn("Is Linear better than GitHub Projects?", entities)).toEqual(new Set(["linear", "gh"]));
  });
});

describe("mention matcher", () => {
  it("doesn't match a longer word: LinearB isn't Linear", () => {
    expect(mentionsEntity("Teams often pair Jira with LinearB for metrics.", linear)).toBe(false);
  });

  it("matches case-sensitively: 'linear workflow' isn't Linear", () => {
    expect(mentionsEntity("It enforces a linear workflow.", linear)).toBe(false);
  });

  it("matches a possessive: Linear's", () => {
    expect(mentionsEntity("Linear's pricing starts at $10.", linear)).toBe(true);
  });

  it("matches a curly-apostrophe possessive: Linear’s", () => {
    expect(mentionsEntity("Linear’s pricing starts at $10.", linear)).toBe(true);
  });

  it("matches a name wrapped in markdown emphasis: **Linear**", () => {
    expect(mentionsEntity("Try **Linear** first.", linear)).toBe(true);
  });

  it("matches the domain case-insensitively", () => {
    expect(mentionsEntity("See Linear.App/pricing for details.", linear)).toBe(true);
    expect(mentionsEntity("see linear.app/pricing", linear)).toBe(true);
  });

  it("matches the domain on a subdomain: docs.linear.app", () => {
    expect(mentionsEntity("Read docs.linear.app first.", linear)).toBe(true);
  });

  it("doesn't match a domain inside a longer host: linear.apple.com", () => {
    expect(mentionsEntity("see linear.apple.com", linear)).toBe(false);
  });

  it("doesn't match a domain alias inside a longer word: notlinear.app", () => {
    expect(mentionsEntity("see notlinear.app", linear)).toBe(false);
  });

  it("doesn't count bare GitHub as GitHub Projects", () => {
    expect(mentionsEntity("Integrates with GitHub and Slack.", githubProjects)).toBe(false);
  });

  it("matches a multi-word name across a line break or extra spaces", () => {
    expect(mentionsEntity("Use GitHub\nProjects or GitHub  Projects.", githubProjects)).toBe(true);
    expect(countMentions("Use GitHub\nProjects or GitHub  Projects.", githubProjects)).toBe(2);
  });

  it("matches the weekday Monday (documented limit)", () => {
    expect(mentionsEntity("The release ships on Monday.", monday)).toBe(true);
  });

  it("counts every occurrence", () => {
    expect(countMentions("Linear is fast. Linear's cycles help. I like Linear.", linear)).toBe(3);
  });

  it("counts a name and a domain that overlap once: Linear.app", () => {
    expect(countMentions("Visit Linear.app today.", linear)).toBe(1);
  });

  it("returns spans in text order, merged where aliases overlap", () => {
    const text = "linear.app and Linear";
    expect(findMentions(text, linear)).toEqual([
      { start: 0, end: 10 },
      { start: 15, end: 21 },
    ]);
  });

  it("treats regex characters in an alias literally", () => {
    const aliases: Alias[] = [{ text: "C++ Tracker", kind: "custom" }];
    expect(mentionsEntity("We use C++ Tracker daily.", aliases)).toBe(true);
    expect(mentionsEntity("We use CCC Tracker daily.", aliases)).toBe(false);
  });

  it("matches a custom alias case-sensitively", () => {
    const aliases: Alias[] = [{ text: "Linear App", kind: "custom" }];
    expect(mentionsEntity("Linear App is fast.", aliases)).toBe(true);
    expect(mentionsEntity("linear app is fast.", aliases)).toBe(false);
  });

  it("ignores an empty alias", () => {
    expect(countMentions("anything", [{ text: "  ", kind: "custom" }])).toBe(0);
  });

  it("finds nothing in empty text", () => {
    expect(countMentions("", linear)).toBe(0);
  });
});

describe("brandMentioned", () => {
  it("is unknown without a stored count (names changed since the run), else whether the count is above 0", () => {
    expect(brandMentioned(undefined)).toBeNull();
    expect(brandMentioned(0)).toBe(false);
    expect(brandMentioned(3)).toBe(true);
  });
});
