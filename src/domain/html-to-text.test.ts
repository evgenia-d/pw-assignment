import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_NESTING_DEPTH, MAX_PAGE_CHARS, htmlToText as convert } from "./html-to-text";

/** The converted text; fails the test if the page was unreadable. */
function htmlToText(html: string) {
  const result = convert(html);
  if (!result) throw new Error("page unreadable");
  return result;
}

const page = (body: string) => `<!doctype html><html><head><title>T</title><style>p{}</style></head><body>${body}</body></html>`;

describe("htmlToText", () => {
  it("drops script, style, template, noscript, svg, nav, header and footer content", () => {
    const html = page(
      "<header>Top bar</header><nav>Menu</nav><script>var x='secret'</script><noscript>Enable JS</noscript>" +
        "<svg><text>icon</text></svg><template><p>hidden</p></template><main><p>Kept text</p></main><footer>Legal</footer>",
    );
    expect(htmlToText(html).text).toBe("Kept text");
  });

  it("puts block elements on their own lines and separates table cells", () => {
    const html = page("<h2>Plans</h2><p>Free</p><ul><li>One</li><li>Two</li></ul><table><tr><td>Basic</td><td>$10</td></tr></table>");
    expect(htmlToText(html).text).toBe("Plans\nFree\nOne\nTwo\nBasic | $10 |");
  });

  it("puts a space between adjacent inline elements", () => {
    expect(htmlToText(page("<p><a href='/a'>Sign up</a><a href='/b'>Contact sales</a></p>")).text).toBe("Sign up Contact sales");
  });

  it("keeps text inside one inline element together", () => {
    expect(htmlToText(page("<p>Linear<strong>App</strong> costs <b>$10</b>.</p>")).text).toBe("LinearApp costs $10.");
  });

  it("drops an inline element that repeats its immediate sibling's text (responsive duplicates)", () => {
    const html = page(
      "<div><span class='visually-hidden'>$10 per user/month</span><span aria-hidden='true'><span>$10 per user/month</span></span></div>" +
        "<div><a href='/signup'>Get started</a><a href='/settings'>Get started</a></div>",
    );
    expect(htmlToText(html).text).toBe("$10 per user/month\nGet started");
  });

  it("keeps repeated table cells and list items (real repeated values, not duplicates)", () => {
    const html = page("<table><tr><td>Unlimited</td><td>Unlimited</td></tr></table><ul><li>Yes</li><li>Yes</li></ul>");
    expect(htmlToText(html).text).toBe("Unlimited | Unlimited |\nYes\nYes");
  });

  it("normalizes the text the way quotes are compared (curly quotes, dashes, NBSP)", () => {
    expect(htmlToText(page("<p>Linear’s plans&nbsp;— “Basic”</p>")).text).toBe(`Linear's plans - "Basic"`);
  });

  it(`caps the text at ${String(MAX_PAGE_CHARS)} characters and flags it truncated`, () => {
    const long = htmlToText(page(`<p>${"word ".repeat(10_000)}</p>`));
    expect(long.truncated).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(MAX_PAGE_CHARS);
    expect(htmlToText(page("<p>short</p>")).truncated).toBe(false);
  });

  it("never splits a surrogate pair at the cap", () => {
    const text = htmlToText(page(`<p>${"a".repeat(MAX_PAGE_CHARS - 1)}😀 more</p>`)).text;
    expect(text.endsWith("a")).toBe(true);
  });

  it(`refuses, quickly, a page nested deeper than ${String(MAX_NESTING_DEPTH)} elements (stack overflow, quadratic selectors)`, () => {
    const started = performance.now();
    expect(convert(`<html><body>${"<span>".repeat(200_000)}x</body></html>`)).toBeNull();
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it(`reads a page nested exactly ${String(MAX_NESTING_DEPTH)} elements deep`, () => {
    // html > body > (depth - 2) divs > p
    const html = `<html><body>${"<div>".repeat(MAX_NESTING_DEPTH - 3)}<p>deep text</p></body></html>`;
    expect(convert(html)?.text).toBe("deep text");
  });

  it("RF1: keeps Linear's Basic and Business prices from the saved /pricing page", () => {
    const { text } = htmlToText(readFileSync("fixtures/pages/linear/pricing.html", "utf8"));
    expect(text).toContain("$10 per user/month");
    expect(text).toContain("$16 per user/month");
    expect(text).not.toContain("$10 per user/month$10 per user/month");
    expect(text).not.toContain("Get startedGet started");
  });

  it("RF1: a page whose prices exist only inside <template> yields text without them", () => {
    const { text } = htmlToText(readFileSync("src/domain/testdata/template-prices.html", "utf8"));
    expect(text).toContain("Basic");
    expect(text).not.toMatch(/\$1\s*[06]/);
  });
});
