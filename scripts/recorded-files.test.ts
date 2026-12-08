import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findKeyLike } from "@/domain/secrets";

/** Every file under `dir`, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe("recorded files", () => {
  it("no fixture or seed file contains an API key", () => {
    const leaks = [...filesUnder("fixtures"), ...filesUnder("seed")]
      .map((path) => ({ path, key: findKeyLike(readFileSync(path, "utf8")) }))
      .filter((f) => f.key !== null);
    expect(leaks).toEqual([]);
  });
});
