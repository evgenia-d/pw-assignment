import { describe, expect, it } from "vitest";
import { errorBodySchema } from "@/contract/run";
import { readJsonBody, withErrors } from "./http";

describe("withErrors", () => {
  it("turns a thrown error into a 500 with the one error shape and no error text", async () => {
    const handler = withErrors((): Response => {
      throw new Error("SQLITE_BUSY: database is locked (params: secret)");
    });
    const res = await handler();
    expect(res.status).toBe(500);
    const body = errorBodySchema.parse(await res.json());
    expect(body.error.code).toBe("internal");
    expect(body.error.message).not.toContain("secret");
  });

  it("passes the handler's own response through", async () => {
    const res = await withErrors(async (n: number) => Promise.resolve(Response.json({ n }, { status: 201 })))(3);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ n: 3 });
  });
});

describe("readJsonBody", () => {
  const message = async (result: Awaited<ReturnType<typeof readJsonBody>>) => (result.ok ? null : errorBodySchema.parse(await result.response.json()).error.message);

  it("refuses a body over 1 MB without parsing it", async () => {
    const big = new Request("http://localhost/", { method: "POST", body: JSON.stringify({ text: "x".repeat(1_100_000) }) });
    expect(await message(await readJsonBody(big))).toBe("Request body is too large.");
  });

  it("stops reading a streamed body without a Content-Length once it passes 1 MB", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(100_000).fill(120);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
      },
    });
    const req = new Request("http://localhost/", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await message(await readJsonBody(req))).toBe("Request body is too large.");
    expect(pulled).toBeLessThan(20);
  });

  it("counts bytes, not characters", async () => {
    const req = new Request("http://localhost/", { method: "POST", body: JSON.stringify({ text: "é".repeat(600_000) }) });
    expect(await message(await readJsonBody(req))).toBe("Request body is too large.");
  });

  it("says a body that isn't JSON isn't JSON", async () => {
    expect(await message(await readJsonBody(new Request("http://localhost/", { method: "POST", body: "{nope" })))).toBe("Expected a JSON body.");
  });

  it("reads an empty body as {}", async () => {
    expect(await readJsonBody(new Request("http://localhost/", { method: "POST" }))).toEqual({ ok: true, value: {} });
  });
});
