import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["better-sqlite3"],
  // Don't let `next dev` write AGENTS.md into the repo; project guidance lives elsewhere.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // No other site may frame the app: a framed "Run now" click would come from our own page and pass the
  // Origin check in src/proxy.ts (clickjacking). SPEC "local-only API".
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ]),
};

export default nextConfig;
