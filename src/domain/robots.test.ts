import { describe, expect, it } from "vitest";
import { robotsAllows } from "./robots";

const AGENT = "MiniPromptwatch";

describe("robotsAllows", () => {
  it("allows everything when robots.txt is empty", () => {
    expect(robotsAllows("", AGENT, "/pricing")).toBe(true);
  });

  it("blocks a path disallowed for every agent", () => {
    expect(robotsAllows("User-agent: *\nDisallow: /private", AGENT, "/private/page")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /private", AGENT, "/pricing")).toBe(true);
  });

  it("follows our own group instead of the * group when one names us (case-insensitive)", () => {
    const txt = "User-agent: *\nDisallow: /\n\nUser-agent: minipromptwatch\nDisallow: /admin";
    expect(robotsAllows(txt, AGENT, "/pricing")).toBe(true);
    expect(robotsAllows(txt, AGENT, "/admin")).toBe(false);
  });

  it("ignores groups for other agents", () => {
    expect(robotsAllows("User-agent: Googlebot\nDisallow: /", AGENT, "/pricing")).toBe(true);
  });

  it("lets the longest matching rule win, and Allow win a tie", () => {
    const txt = "User-agent: *\nDisallow: /docs\nAllow: /docs/billing";
    expect(robotsAllows(txt, AGENT, "/docs/billing-and-plans")).toBe(true);
    expect(robotsAllows(txt, AGENT, "/docs/security")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /a\nAllow: /a", AGENT, "/a")).toBe(true);
  });

  it("supports * wildcards and the $ end anchor", () => {
    const txt = "User-agent: *\nDisallow: /*.pdf$\nDisallow: /search*q=";
    expect(robotsAllows(txt, AGENT, "/files/guide.pdf")).toBe(false);
    expect(robotsAllows(txt, AGENT, "/files/guide.pdf?v=1")).toBe(true);
    expect(robotsAllows(txt, AGENT, "/search?x=1&q=linear")).toBe(false);
  });

  it("treats an empty Disallow as no rule", () => {
    expect(robotsAllows("User-agent: *\nDisallow:", AGENT, "/anything")).toBe(true);
  });

  it("shares rules between consecutive User-agent lines and ignores comments", () => {
    const txt = "# comment\nUser-agent: Googlebot\nUser-agent: *\nDisallow: /tmp # temp files";
    expect(robotsAllows(txt, AGENT, "/tmp/x")).toBe(false);
  });

  it("merges two groups for the same agent", () => {
    const txt = "User-agent: *\nDisallow: /a\n\nUser-agent: *\nDisallow: /b";
    expect(robotsAllows(txt, AGENT, "/a")).toBe(false);
    expect(robotsAllows(txt, AGENT, "/b")).toBe(false);
  });

  it("matches a many-wildcard rule against a long path in linear time (no regex backtracking)", () => {
    const txt = `User-agent: *\nDisallow: /${"*a".repeat(12)}*b`;
    const started = performance.now();
    expect(robotsAllows(txt, AGENT, `/${"a".repeat(200)}`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("matches the query string as part of the path", () => {
    expect(robotsAllows("User-agent: *\nDisallow: /p?ref=", AGENT, "/p?ref=x")).toBe(false);
  });
});
