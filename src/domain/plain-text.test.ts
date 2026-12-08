import { describe, expect, it } from "vitest";
import { toPlainText, withoutBullet } from "./plain-text";

describe("toPlainText", () => {
  it("strips bold markers so **Linear** reads Linear", () => {
    expect(toPlainText("Try **Linear** today")).toBe("Try Linear today");
  });

  it("strips single-star and underscore emphasis", () => {
    expect(toPlainText("*fast* and __clean__ and _calm_")).toBe("fast and clean and calm");
  });

  it("keeps underscores inside words", () => {
    expect(toPlainText("set max_uses to 5")).toBe("set max_uses to 5");
  });

  it("keeps a lone asterisk that isn't emphasis", () => {
    expect(toPlainText("5 * 3 = 15")).toBe("5 * 3 = 15");
  });

  it("drops heading hashes", () => {
    expect(toPlainText("## Pricing\nBasic is $10")).toBe("Pricing\nBasic is $10");
  });

  it("turns [text](url) into its text", () => {
    expect(toPlainText("See ([linear.app](https://linear.app/pricing?utm_source=openai))")).toBe("See (linear.app)");
  });

  it("keeps a link whose URL has parentheses down to its text", () => {
    expect(toPlainText("See ([wikipedia.org](https://en.wikipedia.org/wiki/Linear_(company)?utm_source=openai)).")).toBe("See (wikipedia.org).");
  });

  it("drops inline code ticks", () => {
    expect(toPlainText("run `npm test` now")).toBe("run npm test now");
  });

  it("drops code fences and keeps the code lines", () => {
    expect(toPlainText("Before\n```ts\nconst a = 1;\n```\nAfter")).toBe("Before\nconst a = 1;\nAfter");
  });

  it("turns -, * and + list items into lines starting •", () => {
    expect(toPlainText("- one\n* two\n+ three")).toBe("• one\n• two\n• three");
  });

  it("strips emphasis inside a list item", () => {
    expect(toPlainText("- **Free:** $0")).toBe("• Free: $0");
  });

  it("keeps numbered list markers", () => {
    expect(toPlainText("1. Linear\n2. Jira")).toBe("1. Linear\n2. Jira");
  });

  it("keeps Perplexity [n] markers", () => {
    expect(toPlainText("Linear costs $10[1][2].")).toBe("Linear costs $10[1][2].");
  });

  it("unescapes backslash-escaped characters", () => {
    expect(toPlainText("costs \\$10 \\*per user\\*")).toBe("costs $10 *per user*");
  });

  it("drops blockquote markers and horizontal rules", () => {
    expect(toPlainText("> quoted\n\n---\n\nnext")).toBe("quoted\n\nnext");
  });

  it("turns a markdown table into one line per row with cells joined by ·", () => {
    const md = "| Tool | Best fit |\n|---|:---:|\n| **Linear** | Fast teams |\n| Jira | Big orgs |";
    expect(toPlainText(md)).toBe("Tool · Best fit\nLinear · Fast teams\nJira · Big orgs");
  });

  it("keeps an escaped pipe inside a table cell as part of the cell", () => {
    expect(toPlainText("| a \\| b | c |")).toBe("a | b · c");
  });

  it("keeps a pipe that isn't part of a table", () => {
    expect(toPlainText("Use a | b to pipe")).toBe("Use a | b to pipe");
  });

  it("is deterministic: the same input gives the same output", () => {
    const md = "**Basic at $10 per user per month**\n- **Free:** Free is $0";
    expect(toPlainText(md)).toBe(toPlainText(md));
  });
});

describe("withoutBullet", () => {
  it("drops the list bullet a sentence starts with", () => {
    expect(withoutBullet("• Discovery and feedback: Linear Asks")).toBe("Discovery and feedback: Linear Asks");
  });

  it("leaves a sentence without a bullet as it is", () => {
    expect(withoutBullet("Linear costs $10 • per user")).toBe("Linear costs $10 • per user");
  });
});
