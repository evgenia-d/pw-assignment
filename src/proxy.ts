import { type RequestRefusal, refuseRequest } from "@/domain/local-request";
import { errorResponse } from "@/server/http";

const MESSAGES: Record<RequestRefusal, string> = {
  foreign_host: "This app only answers on localhost.",
  foreign_origin: "Changes are only accepted from the app's own pages.",
};

/**
 * Runs before every page and API route (Next 16 Proxy, Node runtime): refuses requests that didn't come
 * from this machine or, for writes, from the app's own pages. The rule is `refuseRequest`.
 */
export function proxy(request: Request): Response | undefined {
  const refusal = refuseRequest({ method: request.method, host: request.headers.get("host"), origin: request.headers.get("origin") });
  return refusal === null ? undefined : errorResponse(403, refusal, MESSAGES[refusal]);
}

export const config = {
  // Built JS/CSS holds no data; everything else is checked, incl. the image optimizer (it can fetch local paths).
  matcher: ["/((?!_next/static/).*)"],
};
