import { APICallError } from "ai";
import { describe, expect, it } from "vitest";
import { type AttemptRecord, callWithRetry } from "./call";
import { classifyError } from "./errors";

const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, searches: 1 };

function apiError(statusCode: number, responseBody = "{}", headers?: Record<string, string>): APICallError {
  return new APICallError({ message: `HTTP ${statusCode}`, url: "https://api.example/v1", requestBodyValues: {}, statusCode, responseBody, responseHeaders: headers });
}

/** Runs callWithRetry with attempts that throw or succeed in order, and records sleeps and attempts. */
async function run(outcomes: (Error | "ok")[], timeoutMs = 1_000, clock: () => number = () => 0) {
  const sleeps: number[] = [];
  const attempts: AttemptRecord[] = [];
  let calls = 0;
  const result = await callWithRetry({
    shouldStop: () => false,
    timeoutMs,
    attempt: () => {
      const next = outcomes[calls++];
      if (next === undefined) throw new Error("test: no more outcomes");
      if (next === "ok") return Promise.resolve({ value: "answer", usage });
      return Promise.reject(next);
    },
    onAttempt: (a) => attempts.push(a),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    clock,
  });
  return { result, sleeps, attempts, calls };
}

describe("callWithRetry", () => {
  it("returns the value with retries = 1 after a 429 then success", async () => {
    const { result, calls } = await run([apiError(429), "ok"]);
    expect(result).toMatchObject({ ok: true, value: "answer", retries: 1 });
    expect(calls).toBe(2);
  });

  it("records one attempt per call, failed ones included", async () => {
    const { attempts } = await run([apiError(503), "ok"]);
    expect(attempts.map((a) => [a.ok, a.errorKind])).toEqual([
      [false, "server"],
      [true, null],
    ]);
    expect(attempts[1]?.usage).toEqual(usage);
  });

  it("rounds latencies to whole milliseconds (they go into INTEGER columns and the seed schema)", async () => {
    let now = 0;
    const { result, attempts } = await run([apiError(503), "ok"], 1_000, () => (now += 1.4));
    expect(attempts.map((a) => a.latencyMs)).toEqual([1, 1]);
    expect(Number.isInteger(result.latencyMs)).toBe(true);
  });

  it("stops after 2 retries", async () => {
    const { result, calls } = await run([apiError(500), apiError(500), apiError(500), "ok"]);
    expect(result).toMatchObject({ ok: false, kind: "server", retries: 2 });
    expect(calls).toBe(3);
  });

  it("backs off 2s then 4s", async () => {
    const { sleeps } = await run([apiError(500), apiError(500), apiError(500)]);
    expect(sleeps).toEqual([2_000, 4_000]);
  });

  it("does not retry a 400", async () => {
    const { result, calls } = await run([apiError(400), "ok"]);
    expect(result).toMatchObject({ ok: false, kind: "client", retries: 0 });
    expect(calls).toBe(1);
  });

  it("does not retry an out-of-credits 429", async () => {
    const quota = apiError(429, JSON.stringify({ error: { type: "insufficient_quota", message: "You exceeded your current quota" } }));
    const { result, calls } = await run([quota, "ok"]);
    expect(result).toMatchObject({ ok: false, kind: "quota" });
    expect(calls).toBe(1);
  });

  it("fails a call that runs past the timeout without retrying it", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const result = await callWithRetry({
    shouldStop: () => false,
      timeoutMs: 10,
      attempt: (signal) => {
        calls++;
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(signal.reason as Error);
          });
        });
      },
      onAttempt: () => undefined,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
      clock: () => 0,
    });
    expect(result).toMatchObject({ ok: false, kind: "timeout", retries: 0 });
    expect(calls).toBe(1);
  });
});

describe("callWithRetry when recording the attempt fails", () => {
  it("propagates our own error instead of recording a second, failed provider attempt", async () => {
    const attempts: AttemptRecord[] = [];
    const call = callWithRetry({
    shouldStop: () => false,
      timeoutMs: 1_000,
      attempt: () => Promise.resolve({ value: "answer", usage }),
      onAttempt: (a) => {
        attempts.push(a);
        if (a.ok) throw new Error("SQLITE_BUSY");
      },
      sleep: () => Promise.resolve(),
      clock: () => 0,
    });
    await expect(call).rejects.toThrow("SQLITE_BUSY");
    expect(attempts).toHaveLength(1);
  });
});

describe("callWithRetry with a long retry-after", () => {
  it("fails a 429 at once when the provider asks to wait over a minute", async () => {
    const { result, calls } = await run([apiError(429, "{}", { "retry-after": "120" }), "ok"]);
    expect(result).toMatchObject({ ok: false, kind: "rate_limit", retries: 0 });
    expect(calls).toBe(1);
  });
});

describe("classifyError", () => {
  it("treats a 2xx the SDK couldn't process as an invalid response, not a client error", () => {
    expect(classifyError(apiError(200)).kind).toBe("invalid_response");
  });


  it("maps statuses to failure kinds", () => {
    expect(classifyError(apiError(429)).kind).toBe("rate_limit");
    expect(classifyError(apiError(529)).kind).toBe("server");
    expect(classifyError(apiError(401)).kind).toBe("client");
  });

  it("doesn't retry a 408: like every 4xx but 429, it is a client error", () => {
    expect(classifyError(apiError(408)).kind).toBe("client");
  });

  it("reads a short retry-after header", () => {
    expect(classifyError(apiError(429, "{}", { "retry-after": "3" })).retryAfterMs).toBe(3_000);
  });

  it("treats a Perplexity 'requires paid credits' error as quota", () => {
    expect(classifyError(apiError(402, '{"error":{"message":"The Agent API requires paid credits."}}')).kind).toBe("quota");
  });

  it("still retries a rate-limit 429 whose message mentions billing", () => {
    const body = JSON.stringify({ error: { code: "rate_limit_exceeded", type: "requests", message: "Rate limit reached. Visit https://platform.openai.com/account/billing to add a payment method." } });
    expect(classifyError(apiError(429, body)).kind).toBe("rate_limit");
  });

  it("treats OpenAI's insufficient_quota code as quota", () => {
    expect(classifyError(apiError(429, JSON.stringify({ error: { code: "insufficient_quota", type: "insufficient_quota" } }))).kind).toBe("quota");
  });

  it("treats Anthropic's 'credit balance is too low' 400 as quota", () => {
    const body = JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } });
    expect(classifyError(apiError(400, body)).kind).toBe("quota");
  });

  it("treats a fetch TypeError as a network error", () => {
    expect(classifyError(new TypeError("fetch failed")).kind).toBe("network");
  });

  it("keeps the message short", () => {
    expect(classifyError(new Error("x".repeat(2_000))).message.length).toBeLessThanOrEqual(300);
  });
});

describe("callWithRetry when the run has ended", () => {
  it("makes no attempt and fails with run_ended", async () => {
    let calls = 0;
    const result = await callWithRetry({
      shouldStop: () => true,
      timeoutMs: 1_000,
      attempt: () => {
        calls++;
        return Promise.resolve({ value: "answer", usage });
      },
      onAttempt: () => undefined,
      sleep: () => Promise.resolve(),
      clock: () => 0,
    });
    expect(result).toMatchObject({ ok: false, kind: "run_ended" });
    expect(calls).toBe(0);
  });

  it("doesn't retry once the run ends after a failed attempt", async () => {
    let calls = 0;
    const result = await callWithRetry({
      shouldStop: () => calls > 0,
      timeoutMs: 1_000,
      attempt: () => {
        calls++;
        return Promise.reject(apiError(429));
      },
      onAttempt: () => undefined,
      sleep: () => Promise.resolve(),
      clock: () => 0,
    });
    expect(result).toMatchObject({ ok: false, kind: "run_ended", retries: 1 });
    expect(calls).toBe(1);
  });
});
