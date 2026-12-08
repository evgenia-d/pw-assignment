import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".next/**", "node_modules/**", "drizzle/**", "scripts/spikes/**", "next-env.d.ts"] },
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // A rejected promise nobody awaits fails silently and leaves a run stuck "running".
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/consistent-type-imports": "error",
      // Model and page text is untrusted: it is rendered as text, never as HTML (CLAUDE.md hard rules).
      "no-restricted-syntax": [
        "error",
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "Render model and page text as text, never as HTML." },
        { selector: "Property[key.name='dangerouslySetInnerHTML']", message: "Render model and page text as text, never as HTML." },
      ],
    },
  },
  {
    // Client-reachable code: these modules parse HTML (cheerio), which must not reach the browser bundle.
    files: ["src/ui/**/*.{ts,tsx}", "src/features/**/*.{ts,tsx}", "src/contract/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["@/domain/evidence", "@/domain/html-to-text"].map((name) => ({ name, message: "Parses HTML; use @/domain/evidence-vocab or @/ui/labels in client-reachable code." })),
          patterns: [{ group: ["**/domain/evidence", "**/domain/html-to-text"], message: "Parses HTML; use @/domain/evidence-vocab or @/ui/labels in client-reachable code." }],
        },
      ],
    },
  },
  { files: ["**/*.mjs"], ...tseslint.configs.disableTypeChecked },
);
