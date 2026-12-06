/**
 * The API has no login (single user, local), and runs spend money, so only this machine and the app's own
 * pages may use it (SPEC "Local-only API"). The server listens on 127.0.0.1; this rule covers what
 * binding can't:
 * - Host must name this machine. A site whose DNS name is re-pointed at 127.0.0.1 (DNS rebinding) sends
 *   its own name as Host, so it can't read or change anything, even with a GET.
 * - A write (anything but GET/HEAD/OPTIONS) that carries an Origin must come from the same origin. Another
 *   site can make the browser send a "simple" POST without asking first; it carries that site's Origin.
 *   A write without an Origin is let through: browsers always send one on writes, so it's curl or a
 *   script on this machine.
 */

export const REQUEST_REFUSALS = ["foreign_host", "foreign_origin"] as const;
export type RequestRefusal = (typeof REQUEST_REFUSALS)[number];

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The Host header parsed as a URL, or null when it isn't a valid host. */
function parseHost(host: string): URL | null {
  try {
    return new URL(`http://${host}`);
  } catch {
    return null;
  }
}

/** The server speaks plain http on this machine, so the app's own origin is `http://<Host>`. */
function sameOrigin(origin: string, host: URL): boolean {
  try {
    return new URL(origin).origin === host.origin;
  } catch {
    // "null" (sandboxed iframe, file:// page) or garbage.
    return false;
  }
}

/** Null when the request may go on, else why it is refused. */
export function refuseRequest(request: { method: string; host: string | null; origin: string | null }): RequestRefusal | null {
  const host = request.host === null ? null : parseHost(request.host);
  if (!host || !LOCAL_HOSTNAMES.has(host.hostname)) return "foreign_host";
  if (SAFE_METHODS.has(request.method.toUpperCase()) || request.origin === null) return null;
  return sameOrigin(request.origin, host) ? null : "foreign_origin";
}
