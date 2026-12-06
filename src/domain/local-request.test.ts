import { describe, expect, it } from "vitest";
import { refuseRequest } from "./local-request";

const req = (method: string, host: string | null, origin: string | null = null) => ({ method, host, origin });

describe("refuseRequest", () => {
  it("lets a same-origin request from the app through", () => {
    expect(refuseRequest(req("POST", "localhost:3000", "http://localhost:3000"))).toBeNull();
    expect(refuseRequest(req("DELETE", "127.0.0.1:3000", "http://127.0.0.1:3000"))).toBeNull();
    expect(refuseRequest(req("PATCH", "[::1]:3000", "http://[::1]:3000"))).toBeNull();
  });

  it("lets a GET through without an Origin", () => {
    expect(refuseRequest(req("GET", "localhost:3000"))).toBeNull();
  });

  it("lets a cross-site GET through (the browser won't let the other site read the response)", () => {
    expect(refuseRequest(req("GET", "localhost:3000", "https://evil.example"))).toBeNull();
  });

  it("lets a write without an Origin through (curl or a script on this machine; browsers always send one)", () => {
    expect(refuseRequest(req("POST", "localhost:3000"))).toBeNull();
  });

  it("refuses a request whose Host isn't this machine (DNS rebinding), even a GET", () => {
    expect(refuseRequest(req("GET", "evil.example:3000"))).toBe("foreign_host");
    expect(refuseRequest(req("GET", "192.168.1.20:3000"))).toBe("foreign_host");
  });

  it("refuses a rebinding write even though its Origin matches its Host (the Host check comes first)", () => {
    expect(refuseRequest(req("POST", "evil.example:3000", "http://evil.example:3000"))).toBe("foreign_host");
  });

  it("reads the Host case-insensitively", () => {
    expect(refuseRequest(req("GET", "LOCALHOST:3000"))).toBeNull();
  });

  it("refuses a Host with a trailing dot (fails closed)", () => {
    expect(refuseRequest(req("GET", "localhost.:3000"))).toBe("foreign_host");
  });

  it("refuses a write from the same host over another scheme", () => {
    expect(refuseRequest(req("POST", "localhost:3000", "https://localhost:3000"))).toBe("foreign_origin");
  });

  it("refuses a request with no Host or an unparsable one", () => {
    expect(refuseRequest(req("GET", null))).toBe("foreign_host");
    expect(refuseRequest(req("GET", "local host"))).toBe("foreign_host");
  });

  it("doesn't take a local-looking prefix or suffix for this machine", () => {
    expect(refuseRequest(req("GET", "localhost.evil.example"))).toBe("foreign_host");
    expect(refuseRequest(req("GET", "127.0.0.1.nip.io"))).toBe("foreign_host");
  });

  it("refuses a write sent by another site (cross-site POST)", () => {
    expect(refuseRequest(req("POST", "localhost:3000", "https://evil.example"))).toBe("foreign_origin");
  });

  it("refuses a write from another local port (another dev server on this machine)", () => {
    expect(refuseRequest(req("POST", "localhost:3000", "http://localhost:5173"))).toBe("foreign_origin");
  });

  it("refuses a write with an opaque Origin (sandboxed iframe, file:// page)", () => {
    expect(refuseRequest(req("PATCH", "localhost:3000", "null"))).toBe("foreign_origin");
  });

  it("checks the method case-insensitively", () => {
    expect(refuseRequest(req("post", "localhost:3000", "https://evil.example"))).toBe("foreign_origin");
  });
});
