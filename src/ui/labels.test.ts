import { describe, expect, it } from "vitest";
import { MAX_PAGE_BYTES } from "@/domain/evidence";
import { UNAVAILABLE_REASON_LABELS } from "./labels";

describe("UNAVAILABLE_REASON_LABELS", () => {
  it("states the size cap from the constant the fetcher uses", () => {
    expect(UNAVAILABLE_REASON_LABELS.too_large).toBe(`page over ${String(MAX_PAGE_BYTES / 1024 / 1024)} MB`);
  });
});
