/**
 * Saves the seed project's pages to check (seed/linear-config.json → evidenceUrls) into
 * fixtures/pages/linear/: one HTML file per page, each starting with a comment naming its URL and fetch
 * time, plus meta.json (URL → file, status, content type; unavailable pages with their reason). Fetched
 * through the app's own guarded fetcher (SSRF guard, robots.txt, honest UA, 15s, 2MB). Written only by
 * this script, never by hand. No API keys needed.
 * Run: npx tsx --conditions=react-server scripts/save-linear-pages.ts
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSeedConfig } from "@/server/db/seed";
import { USER_AGENT, createLivePageFetcher } from "@/server/fetch/fetch-page";

const DIR = "fixtures/pages/linear";
const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));
const fetcher = createLivePageFetcher();

/** "https://linear.app/docs/billing-and-plans" → "docs_billing-and-plans.html"; the home page → "home.html". */
function fileFor(url: string): string {
  const path = new URL(url).pathname.replace(/^\/+|\/+$/g, "");
  return `${path === "" ? "home" : path.replaceAll("/", "_")}.html`;
}

interface SavedPage {
  url: string;
  file: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string | null;
  fetchedAt: string;
}

const saved: SavedPage[] = [];
const unavailable: { url: string; reason: string; httpStatus: number | null; fetchedAt: string }[] = [];

rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });

for (const url of config.evidenceUrls) {
  const result = await fetcher.fetch(url);
  const fetchedAt = new Date().toISOString();
  if (!result.ok) {
    unavailable.push({ url, reason: result.reason, httpStatus: result.httpStatus, fetchedAt });
    console.log(`unavailable  ${url}  ${result.reason}${result.httpStatus ? ` (${String(result.httpStatus)})` : ""}`);
    continue;
  }
  const file = fileFor(url);
  // "--" can't appear inside an HTML comment; URLs and ISO times never contain it.
  writeFileSync(join(DIR, file), `<!-- recorded by scripts/save-linear-pages.ts: ${url} at ${fetchedAt} -->\n${result.body}`);
  saved.push({ url, file, finalUrl: result.finalUrl, httpStatus: result.httpStatus, contentType: result.contentType, fetchedAt });
  console.log(`saved        ${url}  → ${file}  ${String(result.body.length)} chars`);
}

writeFileSync(
  join(DIR, "meta.json"),
  `${JSON.stringify({ _recorded: { by: "scripts/save-linear-pages.ts", recordedAt: new Date().toISOString(), userAgent: USER_AGENT }, pages: saved, unavailable }, null, 2)}\n`,
);
console.log(`\n${String(saved.length)} saved, ${String(unavailable.length)} unavailable`);
