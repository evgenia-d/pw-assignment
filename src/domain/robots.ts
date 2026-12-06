/**
 * robots.txt matching (RFC 9309, the parts that matter for one polite fetcher): the group naming our
 * product token, else the `*` group(s); within it the longest matching Allow/Disallow wins, Allow on a tie;
 * `*` matches any run of characters and a trailing `$` anchors the end. Unknown lines are ignored.
 * Percent-encoding normalization is not done: Linear's and most sites' rules are plain paths.
 */

interface Rule {
  allow: boolean;
  pattern: string;
}

interface Group {
  agents: string[];
  rules: Rule[];
}

function parse(robotsTxt: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      // An empty Disallow means "nothing disallowed"; an empty Allow adds nothing either.
      if (current && value !== "") current.rules.push({ allow: key === "allow", pattern: value });
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

/**
 * Wildcard match without a RegExp: rules come from any site a model cites, and a backtracking regex over
 * `/*a*a*a…b` freezes the process (measured: 106 s for one 200-char path). This is the classic two-pointer
 * glob match, O(pattern × path) at worst. A rule matches a path prefix unless it ends in `$`.
 */
function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  // An unanchored rule is a prefix match: the same as a trailing "*". Runs of "*" are one "*".
  const p = `${anchored ? pattern.slice(0, -1) : pattern}${anchored ? "" : "*"}`.replace(/\*+/g, "*");
  let pi = 0;
  let si = 0;
  let star = -1;
  let starSi = 0;
  while (si < path.length) {
    if (pi < p.length && p[pi] !== "*" && p[pi] === path[si]) {
      pi++;
      si++;
    } else if (pi < p.length && p[pi] === "*") {
      star = pi++;
      starSi = si;
    } else if (star !== -1) {
      pi = star + 1;
      si = ++starSi;
    } else {
      return false;
    }
  }
  while (p[pi] === "*") pi++;
  return pi === p.length;
}

/** True when `path` (path + query, e.g. "/pricing?x=1") may be fetched by `productToken`. */
export function robotsAllows(robotsTxt: string, productToken: string, path: string): boolean {
  const groups = parse(robotsTxt);
  const token = productToken.toLowerCase();
  const ours = groups.filter((g) => g.agents.includes(token));
  const applicable = ours.length > 0 ? ours : groups.filter((g) => g.agents.includes("*"));
  let best: Rule | null = null;
  for (const rule of applicable.flatMap((g) => g.rules)) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}
