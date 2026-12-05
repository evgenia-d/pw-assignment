import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["better-sqlite3"],
  // Don't let `next dev` write AGENTS.md into the repo; project guidance lives elsewhere.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
