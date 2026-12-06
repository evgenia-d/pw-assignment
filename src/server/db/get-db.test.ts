import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const g = globalThis as typeof globalThis & { __promptwatchDb?: { $client: { close(): void } } };
const dir = mkdtempSync(join(tmpdir(), "promptwatch-getdb-"));

afterEach(() => {
  g.__promptwatchDb?.$client.close();
  delete g.__promptwatchDb;
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("getDb (RF4)", () => {
  it("returns the same connection when the module is loaded twice (dev hot reload)", async () => {
    vi.stubEnv("DATABASE_PATH", join(dir, "test.db"));
    vi.resetModules();
    const first = (await import("./client")).getDb();
    vi.resetModules();
    const second = (await import("./client")).getDb();
    expect(second).toBe(first);
  });
});
