# Mini Promptwatch

Asks AI assistants the questions a buyer would ask about a brand, measures how often they mention it against its competitors, and fact-checks what they say about it against the brand's own pages, with verbatim quotes that are checked in code before anything is shown.

The demo brand is **Linear** (linear.app), compared with Jira, GitHub Projects, Notion and Monday.

## Quick start

```bash
npm install && npm run dev      # Node ≥ 22.12; open http://localhost:3000 (listens on 127.0.0.1 only)
```

`npm run dev` applies the migrations and, on an empty database, imports the **recorded run** (`seed/run-*.json`): a real Linear check, so every tab works **without any API key**. The header tags it "Recorded run · date".

To run your own checks, copy `.env.example` to `.env.local`:

| Variable | Needed for |
|---|---|
| `ANTHROPIC_API_KEY` | **Required for Run now and Re-check.** Claim extraction, grouping and judging, and the Claude answer column. |
| `OPENAI_API_KEY` | Optional: the GPT answer column. |
| `PERPLEXITY_API_KEY` | Optional: the Perplexity answer column. A provider without a key is skipped and the Prompts tab says so. |
| `MODEL_TIER` | `dev` (cheap answer models, default) or `demo` (the models of the recorded run). |
| `DATABASE_PATH` | SQLite file, default `data/promptwatch.db`. Delete it to start over from the recorded run. |

Other commands: `npm run check` (typecheck + lint + tests), `npm run build && npm start`.

## The recorded Linear run

`seed/run-2026-12-08.json`: one Run now on 2026-12-08, 8 prompts × 2 answer models (Claude Opus 5.5 and GPT-6.2 Astra, both with web search; Perplexity left out, see Known limits), fact-checked against 15 configured linear.app pages and the 30 pages the answers cited (29 third-party, 1 competitor). 16 of 16 answers succeeded, in 4 min 54 s.

| | Claude Opus 5.5 | GPT-6.2 Astra | All |
|---|---|---|---|
| Answers naming Linear | 8 / 8 | 7 / 8 | 15 / 16 |
| Claim mentions checked | 83 | 54 | 137 |
| Confirmed | 73 | 43 | 116 |
| Conflicting | 1 | 0 | 1 |
| Inconclusive | 9 | 11 | 20 |
| **Accuracy** | **88%** | **80%** | **85%** |

- 90 claim groups: 69 confirmed, 1 conflicting, 20 inconclusive, 0 Couldn't check, 0 Needs update. 343 quotes stored, every one an exact passage of its page; 0 dropped.
- The one conflict: Claude said "Linear initiatives nest into projects"; three third-party guides it was checked against say initiatives contain projects (the reverse). linear.app's configured pages don't say, so the Overview line reads "contradict a checked page", not linear.app. The verdict reads "nest into" literally; the rest of Claude's sentence ("a planning layer that spans from OKRs down to individual issues") suggests it meant initiatives above projects, so a reader may side with Claude.
- 19 of the 20 inconclusive groups are claims no checked page states (e.g. "Linear's app load time is about 0.5 seconds", sandbox pricing for coding agents). The other is an extraction miss: asked about the free plan, GPT's "file uploads up to 10 MB" became "Linear's file uploads are limited to 10 MB per file.", losing "Free plan", while Claude's same fact kept it and is Confirmed. None came from third-party pages disagreeing.
- 19 of the 116 confirmed mentions (18 groups) rest only on third-party pages: linear.app's pages say nothing about them. They count in full, and the Overview says how many. One is circular: the page that "confirms" Claude's sentence about a 2024 changelog is the one Claude copied it from.
- Two identical rows read "Linear is SOC 2 Type II compliant.": one claim's value was "yes", the other's "SOC 2 Type II", so the guard kept them apart.
- **Fixed after this recording** (in code and tests, not in the seed; re-recording costs ~$7): extraction now reads the question as data, so the 10 MB claim would keep "Free plan"; the grouping guard counts a value that only repeats its attribute as "yes" (what's left must be one generic word like "compliance"), so the two SOC 2 rows would merge (it touches 1 of the run's 138 claims).
- Competitors named alongside: Jira 6 / 16 answers, GitHub Projects 4, Notion 4, Monday 3.

## Screenshots

<!-- SCREENSHOTS: added after the screen recording (Overview, Prompts with the answer overlay, Claims with a conflicting claim and its quote). -->

## Architecture

One Next.js process (App Router, route handlers on the Node runtime) with a SQLite database (better-sqlite3, WAL) through Drizzle. A run is an in-process background job; the browser polls its status every ~2 s while it is active.

```
src/domain/     pure rules, no I/O: quote and span checks, text normalization, markdown → plain text,
                mention matcher, URL normalization, verdicts/outcomes/"Decided by", score, grouping guard, cost
src/server/     I/O: db (schema, migrations, seed), providers, page fetcher + SSRF guard, pipeline stages,
                run runner, and one read function per tab (overview, prompt-table, claims, answer-detail)
src/contract/   zod schemas for API responses and LLM outputs; TypeScript types are inferred from them
src/app/        pages and thin route handlers (parse → one server call → response)
src/features/   the three tab screens; src/ui/ small shared components
fixtures/       recorded LLM outputs and saved Linear HTML for tests; seed/ the recorded run
```

**A run, stage by stage** (`src/server/pipeline/`), each stage writing its rows in one `BEGIN IMMEDIATE` transaction:

1. **Answers**: every prompt × configured provider, web search on (Claude `web_search` up to 5 searches, OpenAI `web_search`, Perplexity Sonar), ~3 concurrent per provider, 120 s timeout, 2 retries with backoff on 429/5xx/network only. A provider that fails doesn't affect the others.
2. **Plain text and mentions**: markdown stripped by a deterministic function; one text used for extraction, spans, mentions and display. Mentions: case-sensitive, word-boundary match on names and aliases ("LinearB" and "linear workflow" are not Linear).
3. **Extract** (Claude Sonnet 5.5): atomic claims about Linear, each with the answer sentence it came from. The sentence must be found verbatim in the answer, or the claim is rejected and counted.
4. **Group** (Sonnet 5.5): one call over the run's claims, then a code guard splits any group whose values or polarity differ ("$8" never merges with "$10").
5. **Evidence**: Linear's 15 configured pages plus up to 3 third-party pages the group's answers cited, all fetched through the SSRF guard.
6. **Judge** (Claude Opus 5.5): per page, labeled quotes (supports / contradicts / related). Every quote is checked as an exact substring of the stored page text.
7. **Outcomes**: verdicts, outcome, score and cost, computed in code.

The database enforces one active run per project (a partial unique index, so a second Run now gets 409). Runs left running when the server stops are marked `interrupted` on the next start.

## How claims, evidence and verdicts work

- **Claim**: one checkable fact about Linear from one answer ("Linear's Basic plan costs $10 per user per month"), with category, attribute, value, polarity (affirms / denies) and qualifiers ("billed yearly", "around"). Opinions ("a solid pick") are not claims. Comparisons keep only the Linear side.
- **Evidence**: the brand's own pages are the authority. Third-party pages an answer cited are read too, but they decide only when the own site says nothing. Pages are fetched fresh for each check: robots.txt respected, honest User-Agent, 15 s, 2 MB, HTML only, text capped at 40,000 characters (flagged "truncated"). The judge reads own pages whole and the first 15,000 characters of each cited third-party page (cited pages are sent uncached on every call and were most of its cost); the Claims panel says so on each page it applies to. A page that can't be read is **Unavailable** with a reason, never "Nothing relevant".
- **Quote**: 20–400 characters of the page text, compared after one normalization of both sides (curly quotes, dashes, NBSP, whitespace). A quote the judge returns that isn't on the page gets one retry, then it is dropped and counted ("3 quotes dropped" at the bottom of Claims). No quote, no verdict.
- **Verdict per page** (code, from the verified quote labels): Supports (≥1 supports, 0 contradicts), Contradicts (the reverse), Mixed (both), Nothing relevant (only related quotes or none).
- **Outcome per claim**: own pages first. Any Supports and no Contradicts/Mixed → **Confirmed**; otherwise **Conflicting**. If no own page speaks, third-party pages decide, but only when they agree: all supporting → Confirmed (marked "third-party only"), all against → Conflicting; some for and some against → **Inconclusive** ("third-party pages disagree"), because no page is the authority and one stale blog shouldn't make the AI "wrong". Nobody speaks → **Inconclusive**. If the judge fails after retries → **Couldn't check** (no outcome, left out of the score).
- **Decided by**: the pages at the deciding tier whose verdict produced the outcome, all of them, not one picked by a ranking rule.
- **Needs update**: two Linear pages disagree on a claim (one supports, another contradicts). Nothing tells us which page is right, so both are listed with their quotes.
- **Read-time check**: every screen re-verifies each stored quote against the stored page text before showing it and works out the outcome again from the quotes that pass, so Overview, Prompts and Claims always agree and nothing unverified reaches the screen.
- **Untrusted text**: answers and pages are wrapped in delimited blocks the prompt names as data; the extractor and judge get no tools; their output is schema-validated and every span and quote is checked in code. A test page with instructions aimed at the model still needs verified quotes.

**Re-check vs Run now.** *Run now* asks the models again (stages 1–7): use it to see whether AI answers changed. *Re-check claims* (Claims tab) reuses the stored answers and re-reads the pages (stages 3–7): use it after fixing your site, to see whether the site now supports what the AI said. Re-check never calls the answer providers.

## Accuracy score

**Accuracy = confirmed claim mentions ÷ checked claim mentions**, for the latest run, overall and per model.

- A *claim mention* is one answer stating one claim group (counted once per answer, even if the answer repeats it).
- *Checked* = the group has an outcome. Inconclusive counts in the denominator (an unverifiable claim isn't accurate); Couldn't check is left out.
- Nothing checked → "—", never 0%.
- A claim confirmed only by third-party pages (linear.app silent) counts as confirmed. The card says how many confirmed mentions rest only on third-party pages, so the share is visible; a blog can repeat the AI's own source.

## Cost per check

Every LLM call writes a usage row (step, model, tokens, cache reads/writes, searches, cost in integer micro-dollars), including failed attempts. The Overview cost line sums them by stage; "per claim checked" = (extraction + grouping + judging) ÷ claim groups checked (a group whose pages all failed to load counts, though it made no judge call). A call whose price is unknown makes the total "unknown", never $0.

The recorded run, from its usage log (122 calls, none failed):

| Stage | Model | Calls | Input tokens (cache read) | Output tokens | Cost |
|---|---|---|---|---|---|
| Answers | Claude Opus 5.5 + web search | 8 | 113k | 9.2k | $0.72 |
| Answers | GPT-6.2 Astra + web search | 8 | 89k (31k) | 3.2k | $0.93 |
| Extraction | Sonnet 5.5 | 15 | 40k | 18.5k | $0.27 |
| Grouping | Sonnet 5.5 | 1 | 12k | 3.3k | $0.06 |
| Judging | Opus 5.5 | 90 | 3.69M (2.88M) | 59k | $5.04 |
| **Total** | | **122** | | | **$7.01** |

**Per claim checked: $0.060** ((extraction + grouping + judging) ÷ 90 groups). Judging is 72% of the run: each claim is sent with all 15 own pages (~32k tokens, cached after the first call, so 78% of judge input is cache reads) plus its cited pages. Answers are $0.10 per prompt per model.

Prices live in `src/server/config/models.ts` (checked 2026-12-04). Opus 5.5 and Sonnet 5.5 cache reads are 5% of the input price ($0.20 and $0.10 per million tokens, checked 2026-12-06). Two prices are not verified and are set to overstate rather than understate: OpenAI cached input is charged at the full input price, and Haiku cache reads at 10% of input.

## Decisions and trade-offs

Chose X because Y; the alternative was Z; I'd change my mind if W.

| Area | Choice | Why | Alternative | Would change if |
|---|---|---|---|---|
| Storage | SQLite (WAL) via Drizzle | one-command start, single user, LLM-latency-bound | Postgres in Docker | deploying serverless or adding a worker |
| Jobs | in-process background job, polling every 2 s | no extra services, refresh-safe | Redis queue, SSE | multiple instances or many viewers |
| Active run | partial unique index on active runs → 409 | the database refuses the second run itself | check-then-insert (two clicks both start) | several writers on Postgres (advisory lock) |
| Seed | one real recorded run with the project, original ids, imported into an empty DB | reviewers may have no keys; live answers change | config only; remap ids on import | the file got too large for the repo |
| Answers | no system prompt, web search on | purest "API as stand-in" | neutral system prompt with date | answers ignored recency badly |
| Plain text | one deterministic markdown-stripped text for extraction, spans, mentions, display | underlines and spans can't drift | raw markdown | providers returned rich structure worth keeping |
| Mentions | deterministic word-boundary matcher, competitors cost no calls | testable, free | LLM mention detection | aliases missed common variants |
| Grouping | one LLM call + a code guard that splits differing values | embeddings merge "$8" with "$10"; a wrong merge hides an error | embeddings, field-key rules | runs grew past ~150 claims |
| Evidence | all 15 own pages as one prompt-cached bundle + ≤3 cited pages per claim | retrieval misses silently turn true claims Inconclusive | keyword top-K passages | own pages exceeded ~50 |
| Authority | own site decides; third party only when the own site is silent, and only if third-party pages agree (else Inconclusive) | the brand's site is the ground truth about the brand; one stale blog shouldn't make the AI "wrong" | symmetric rules; any third-party "against" page → Conflicting | — |
| Cited page cap | the judge reads the first 15,000 characters of a cited third-party page; own pages whole | cited pages are uncached in every judge call and were most of its cost | send the stored 40,000 | a fact the AI cited sat deep in long pages |
| Extraction input | the answer plus its question, both as data; the question may only supply an implied subject: a claim whose value the question states but its own sentence doesn't is rejected in code, and spans come from the answer | "file uploads up to 10 MB", asked about the free plan, lost "Free plan" and came out Inconclusive | the answer alone (smaller prompt) | the extractor began copying facts from the question |
| Claim text | a one-claim group is judged on the claim's own sentence; a merged group on the grouper's canonical sentence (kept only if it states the group's value) | the grouper's rewrite once dropped "before rising to $16 in October 2025" and a true claim turned Conflicting | always the canonical sentence | merged groups lost conditions too |
| Complete sets | a full list contradicts only within what it lists: every paid tier says nothing about a free plan, so leaving it out is Nothing relevant | the judge marked linear.app/switch Contradicts for "Linear has a free plan" because it listed only the paid tiers | any omission from a list contradicts | a page's scope wasn't clear from the page and real errors slipped through as Nothing relevant |
| Verdicts | computed in code from verified quote labels | no verdict without a verified quote | LLM verdicts | — |
| Quote cap | keeps the first supports and first contradicts quote first | the cap can never change a verdict | model order | — |
| Read path | quotes re-verified and outcomes re-derived at read time on every tab | tabs can't disagree; nothing unverified shown | trust stored columns (a mismatch is logged) | read cost mattered |
| SSRF | `request-filtering-agent` checks the address where the connection is made; manual redirects re-checked (≤5) | a resolve-then-check can be raced by DNS | hand-written ranges + pinned lookup | — |
| robots.txt | linear wildcard matcher | a regex took 106 s on a hostile rule | regex | — |
| Hidden text | kept | Linear's prices sit in a visually-hidden span for screen readers | strip hidden elements | pages used hidden text to game checks |
| Latency | rounded to whole milliseconds when measured; the seed export re-reads its file through the import schema | `performance.now()` fractions stored in INTEGER columns made the seed fail its own import | a lenient seed schema | a column needed real decimals |
| Money | integer micro-dollars; unknown price → "unknown" | float sums drift; under-reporting is worse than unknown | floats; 0 with a footnote | every price verified |
| Failures | fixed error labels in the UI, details only in logs | provider error bodies never reach the browser | show the provider message | — |
| UI | three tabs (Overview, Prompts, Claims), filters in the URL, one API call per tab | Overview links open filtered tabs | five tabs (Answers, Pages) | users needed to browse answers |
| Delete prompt | hard delete + cascade, refused (409) during a run, empty groups removed in one transaction | metrics can't drift | soft delete | history per prompt mattered |
| Dialogs | native `<dialog>`, `<select>`, `<details>` | no new Radix dependencies | shadcn Dialog/Select/Sheet | — |

## Known limits

- **One run is a noisy sample.** Answers vary between runs, so a single run's visibility and accuracy move by several points.
- **API answers stand in for app answers** (per the brief): no app system prompt, memory or location.
- **JavaScript-only content is invisible.** Pages are read as server HTML; a price shown only by client code reads as "not stated" (Inconclusive), and a near-empty page is marked unavailable.
- **Quote links can't reach text inside page widgets.** A quote link (`#:~:text=`) scrolls to the quote on the live page, but linear.app draws its prices with an animated number component the browser's text search can't enter, so a link to a pricing quote opens the page without a highlight. Snapshot always shows the quote marked on the stored copy.
- **Own evidence is the configured page list.** An unlisted linear.app page an answer cited is not fetched; old blog or changelog posts are out on purpose.
- **Needs update needs two own pages that disagree.** Linear's pages may simply agree, so the demo may show "Needs update: none".
- **Mentions are exact.** "Monday" the weekday counts as Monday.com; a brand alias nobody configured is missed.
- **A cited page can sway labels, not quotes.** Third-party pages share the judge call with the own pages. An injected page can't plant a quote (every quote must be on the page it's attributed to) and can't set an outcome (that's code), but it could push the model to label a real linear.app quote "contradicts". Next step: judge cited pages in a separate call from the own pages.
- **Opinions still slip into extraction** now and then ("Linear's reporting is cleaner but shallower than Jira's"); they end up Inconclusive, which lowers the score rather than inflating it.
- **Grouping prefers splitting.** Yes/no claims group only when their attribute matches after normalization, so "request the SOC 2 report via the Trust Center" worded two ways can show as two rows. A missed merge shows one fact twice; a wrong merge would check one claim against another's evidence.
- **Third-party evidence is per group.** A group is checked against the pages its own answers cited, so a claim and its reverse can meet different pages: in the recorded run "initiatives nest into projects" is Conflicting from three guides, while "Initiatives can contain Projects" (cited elsewhere) is Inconclusive.
- **Judge input**: one claim group's qualifiers are merged, so a group with mixed conditions ("billed yearly" and "monthly") is judged against both.
- **Perplexity** isn't in the recorded run: its token prices aren't in the price table yet, so its cost would read "unknown". `[n]` markers render as superscripts, not links (stored citation positions are after dedupe).
- **No auth, local only.** Single local user: the server listens on 127.0.0.1, and a request for another host name (DNS rebinding) or a write from another site gets 403, and no other site may frame the app (clickjacking). Snapshot ids can be read across projects.
- **Runs can't be cancelled**, and background jobs live only in the one server process.

## Skipped (and why)

- **Mark a claim Accurate / Inaccurate** (bonus B1): marks need a claim identity that lasts across runs; claims are regrouped per run.
- **Opposite claims** ("has a free plan" vs "has no free plan", B2) are kept apart by polarity but not linked as opposites.
- **"Leans confirmed / leans conflicting"** (B3).
- **Scheduled runs and per-claim history** (B4): needs a scheduler and claim identity across runs.
- **Retry button on a failed answer**: a retry must re-run extraction → judging for the whole run; Run now does that.
- **Re-check of a single claim**, **hedge underline** in the mention sentences, **competitor suggestions** on project create.
- **Gemini** (returns redirect citation URLs), auth, deployment, Playwright e2e tests.

## With another week

- Discover competitors from the answers ("Also mentioned by AI: Asana ×6 · Track") instead of a fixed list.
- Claim identity across runs: per-claim history, marks (B1), and a daily scheduled run (B4).
- Several runs per prompt to report visibility with a range instead of one sample.
- Render JavaScript-only pages in a headless browser when the static text looks empty.
- Measure the cost drop of the 15,000-character cap on cited third-party pages, and whether it misses facts.
- Perplexity end to end, with `[n]` linked to the provider's original citation index.

## How AI tools were used

Claude Code wrote the code. I wrote the spec (`plans/`, not committed) with it first: requirements, every decision above with its alternative, edge cases, and a build plan of ten slices. Each slice was built test-first on the domain rules, then reviewed by two review agents (a full-stack reviewer against the spec and a backend reviewer for data integrity, concurrency, SSRF, prompt injection and secrets); their findings were fixed or consciously skipped before I reviewed and committed. Short spikes with real keys checked the provider APIs and the judge before any code relied on them. Fixtures and the seed run are written only by scripts.

## Tests

`npm run check` runs typecheck, lint and the Vitest suite (no network, no keys). It covers the domain rules (quote and span checks, normalization, mention matcher cases like "LinearB" and "**Linear**", verdict and outcome rules, score, grouping guard, cost math), the SSRF guard (private/loopback/link-local/metadata IPv4 and IPv6, IPv4-mapped, decimal/hex/octal forms, a public host redirecting to a private one), the pipeline end to end with fake LLM clients and saved Linear HTML (a page with instructions aimed at the model, a quote not on the page, a span not in the answer, 429 then success, a provider failing entirely, invalid JSON), the route handlers (400/404/409, cascading delete), the local-only rule (403 for a foreign Host, a cross-site write or Origin `null`), the seed round trip, and every recorded fixture against its schema.
