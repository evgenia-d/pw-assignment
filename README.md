# Mini Promptwatch

Asks AI assistants the questions a buyer would ask about a brand, measures how often they mention it against its competitors, and fact-checks what they say against the brand's own pages, with verbatim quotes checked in code before anything is shown.

The demo brand is **Linear** (linear.app), compared with Jira, GitHub Projects, Notion and Monday.

## Quick start

```bash
npm ci && npm run dev
```

Needs Node ≥ 22.12. Then open http://localhost:3000 (the app listens on 127.0.0.1 only).

Use `npm ci`, not `npm install`: npm 11's `npm install` skips the native binding Vitest needs, so `npm run check` fails (the app itself still runs).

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

## Results: Linear

The recorded run in `seed/run-2026-12-08.json` (shown on first start, no key needed): 8 prompts × 2 answer models (Claude Opus 5.5 and GPT-6.2 Astra, both with web search), checked against 15 configured linear.app pages and the 30 pages the answers cited. 16 of 16 answers succeeded.

| | Claude Opus 5.5 | GPT-6.2 Astra | All |
|---|---|---|---|
| Answers naming Linear | 8 / 8 | 7 / 8 | 15 / 16 |
| Claim mentions checked | 83 | 54 | 137 |
| Confirmed | 73 | 43 | 116 |
| Conflicting | 1 | 0 | 1 |
| Inconclusive | 9 | 11 | 20 |
| **Accuracy** | **88%** | **80%** | **85%** |

- 90 claim groups; 343 quotes stored, every one an exact passage of its page; 0 dropped.
- **The one conflict:** Claude said "Linear initiatives nest into projects"; three third-party guides say initiatives contain projects. linear.app's configured pages don't say, so third-party pages decided it.
- **19 of the 116 confirmed mentions rest only on third-party pages** (linear.app says nothing about them). They count toward the score, and the Overview shows how many.
- **Known in the seed, fixed in code since:** two rows read "Linear is SOC 2 Type II compliant." (the grouping guard now merges them), and GPT's "file uploads up to 10 MB", asked about the Free plan, lost "Free plan" and came out Inconclusive (extraction now reads the question). Re-recording costs ~$7.

**Overview:** visibility against competitors, accuracy by model, what's worth a look, and the run's cost.

![Overview](docs/screenshots/overview.png)

**Prompts, with an answer open:** its claims and outcomes, and the sentence each came from marked in the answer.

![Prompts with an answer open](docs/screenshots/prompts-answer.png)

**Claims, on the one conflict:** what the AI said against what the page says, and the three pages that decided it, each with its verified quote.

![Claims: a conflicting claim](docs/screenshots/claims-conflict.png)

**Snapshot:** the quote marked in the stored copy of the page it was checked against.

![Snapshot of a checked page](docs/screenshots/snapshot.png)

## Architecture

One Next.js process (App Router, Node runtime) with SQLite (better-sqlite3) through Drizzle. A run is an in-process background job; the browser polls its status while it runs.

```
src/domain/     pure rules, no I/O: quote and span checks, normalization, markdown → plain text,
                mention matcher, URL normalization, verdicts/outcomes, score, grouping guard, cost
src/server/     I/O: db, providers, page fetcher + SSRF guard, pipeline stages, run runner, one read function per tab
src/contract/   zod schemas for API responses and LLM outputs; TypeScript types are inferred from them
src/app/        pages and thin route handlers
src/features/   the three tab screens; src/ui/ small shared components
fixtures/       recorded LLM outputs and saved Linear HTML for tests; seed/ the recorded run
```

**A run, stage by stage** (`src/server/pipeline/`):

1. **Answers**: every prompt × provider with web search on. Timeouts and retries on 429/5xx; a provider that fails doesn't affect the others.
2. **Plain text and mentions**: markdown stripped once; brand and competitors matched by name and alias on word boundaries ("LinearB" is not Linear).
3. **Extract** (Sonnet 5.5): one fact per claim, each with the answer sentence it came from. That sentence must be found verbatim in the answer, or the claim is rejected.
4. **Group** (Sonnet 5.5): one call over the run's claims, then a code guard splits any group whose values differ ("$8" never merges with "$10").
5. **Evidence**: Linear's 15 configured pages plus up to 3 third-party pages the answers cited, fetched through the SSRF guard.
6. **Judge** (Opus 5.5): labeled quotes per page (supports / contradicts / related). Every quote must be an exact substring of the stored page text.
7. **Outcomes**: verdicts, outcome, score and cost, computed in code.

The database allows one active run per project (a second Run now gets 409).

## How claims, evidence and verdicts work

- **Claim**: one checkable fact about Linear ("Linear's Basic plan costs $10 per user per month"), with attribute, value, polarity and qualifiers. Opinions are not claims.
- **Evidence**: the brand's own pages are the authority. Cited third-party pages decide only when the own site says nothing. A page that can't be read is **Unavailable**, never "Nothing relevant".
- **Quote**: 20–400 characters, compared after normalizing quotes, dashes and whitespace. A quote not on the page gets one retry, then is dropped and counted. No quote, no verdict.
- **Verdict per page** (code, from verified quote labels): Supports, Contradicts, Mixed (both), or Nothing relevant.
- **Outcome per claim**: if an own page supports and none contradicts or is Mixed → **Confirmed**; if an own page contradicts or is Mixed → **Conflicting**. If no own page speaks, third-party pages decide only when they agree; otherwise, or when nobody speaks → **Inconclusive**. If the judge fails → **Couldn't check** (left out of the score).
- **Needs update**: two Linear pages disagree on a claim. Nothing tells us which one is right, so both are listed with their quotes.
- **Read-time check**: every screen re-verifies stored quotes against the stored page text before showing them, so the tabs always agree and nothing unverified is shown.
- **Untrusted text**: answers and pages go into prompts as delimited data; outputs are schema-validated, and every span and quote is checked in code.

**Re-check vs Run now.** *Run now* asks the models again. *Re-check claims* reuses the stored answers and re-reads the pages: use it after fixing your site. Re-check never calls the answer providers.

## Accuracy score

**Accuracy = confirmed claim mentions ÷ checked claim mentions**, for the latest run, overall and per model.

- A *claim mention* is one answer stating one claim group (counted once per answer).
- Inconclusive counts in the denominator (an unverifiable claim isn't accurate); Couldn't check is left out.
- Nothing checked → "—", never 0%.

## Cost per check

Every LLM call writes a usage row (step, model, tokens, cost in integer micro-dollars), failed attempts included. An unknown price makes the total "unknown", never $0. The recorded run:

| Stage | Model | Calls | Cost |
|---|---|---|---|
| Answers | Claude Opus 5.5 + web search | 8 | $0.72 |
| Answers | GPT-6.2 Astra + web search | 8 | $0.93 |
| Extraction | Sonnet 5.5 | 15 | $0.27 |
| Grouping | Sonnet 5.5 | 1 | $0.06 |
| Judging | Opus 5.5 | 90 | $5.04 |
| **Total** | | **122** | **$7.01** |

**Per claim checked: $0.060** ((extraction + grouping + judging) ÷ 90 groups). Judging is 72% of the cost; the 15 own pages are prompt-cached across calls. Prices are in `src/server/config/models.ts`; unverified ones are set to overstate.

## Decisions and trade-offs

| Area | Choice | Why | Alternative | Would change if |
|---|---|---|---|---|
| Storage | SQLite via Drizzle | one-command start, single user | Postgres in Docker | deploying or adding a worker |
| Jobs | in-process background job + polling | no extra services | Redis queue, SSE | multiple instances |
| Seed | one real recorded run, imported into an empty DB | reviewers may have no keys; live answers change | config only | the file got too large |
| Mentions | deterministic word-boundary matcher | testable, free | LLM mention detection | aliases missed common variants |
| Grouping | one LLM call + a code guard that splits differing values | a wrong merge would hide an error | embeddings | runs grew past ~150 claims |
| Evidence | all own pages as one cached bundle + ≤3 cited pages per claim | retrieval misses silently turn true claims Inconclusive | keyword top-K passages | own pages exceeded ~50 |
| Authority | own site decides; third party only when it's silent and third-party pages agree | one stale blog shouldn't make the AI "wrong" | any page against → Conflicting | a trusted third-party tier existed |
| Verdicts | computed in code from verified quote labels | no verdict without a verified quote | LLM verdicts | — |
| Read path | quotes re-verified at read time on every tab | tabs can't disagree | trust stored columns | read cost mattered |
| SSRF | `request-filtering-agent` checks the address at connect time; redirects re-checked | resolve-then-check can be raced by DNS | hand-written IP ranges | — |

## Known limits

- **One run is a noisy sample.** Answers vary between runs, so visibility and accuracy move by several points.
- **API answers stand in for app answers** (per the brief): no app system prompt, memory or location.
- **JavaScript-only content is invisible.** A price rendered only by client code reads as "not stated".
- **Third-party-only confirmations count.** A blog can repeat the AI's own source; the Overview shows how many confirmed mentions rest only on third-party pages.
- **Own evidence is the configured page list.** An unlisted linear.app page an answer cited is not fetched.
- **Extraction isn't perfect.** Opinions sometimes slip through (they end up Inconclusive, lowering the score), and a claim can lose a condition like "on the Free plan".
- **Grouping prefers splitting.** The same fact can show as two rows; a wrong merge would be worse.
- **A cited page can sway labels, not quotes.** An injected page can't plant a quote or set an outcome, but could push the judge to mislabel a real quote. Next step: judge cited pages in a separate call.
- **Perplexity** isn't in the recorded run (its prices aren't in the price table yet).
- **No auth, local only**, and runs can't be cancelled.

## Skipped

- Bonus items: user marks (B1), linked opposite claims (B2), "leans" outcomes (B3), scheduled runs and history (B4). Marks and history need a claim identity across runs.
- Retry button for a failed answer, single-claim re-check, competitor suggestions.
- Gemini, auth, deployment, end-to-end browser tests.

## With another week

- Discover competitors from the answers instead of a fixed list.
- Claim identity across runs: per-claim history, user marks, a daily scheduled run.
- Several runs per prompt, to report visibility as a range.
- Render JavaScript-only pages in a headless browser when the static text looks empty.
- Perplexity end to end.

## How AI tools were used

Claude Code wrote the code. I wrote the spec with it first (requirements, decisions with alternatives, edge cases, a build plan in slices). Each slice was built test-first on the domain rules, then reviewed by two review agents before I reviewed and committed. Short spikes with real keys checked the provider APIs before any code relied on them. Fixtures and the seed run are written only by scripts.

## Tests

`npm run check` runs typecheck, lint and Vitest, with no network and no keys. It covers the domain rules, the SSRF guard (private, IPv6 and odd IP forms, redirects to private hosts), the pipeline end to end with fake LLM clients and saved Linear HTML (including an injected page, a quote not on the page and a failing provider), the route handlers, and every recorded fixture against its schema.
