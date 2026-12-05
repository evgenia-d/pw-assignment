import { defineConfig } from "drizzle-kit";

// Only used by `npm run db:generate` to write migrations; the app applies them itself.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
