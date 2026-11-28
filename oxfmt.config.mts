import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...ultracite.ignorePatterns,
    "**/*.md",
    "**/*.mdx",
    "**/*.yaml",
    "**/*.yml",
    "drizzle/meta/**",
    "skills-lock.json",
  ],
  sortImports: {
    ...ultracite.sortImports,
    groups: ["builtin", "external", "internal", ["parent", "sibling", "index"]],
    newlinesBetween: false,
    partitionByNewline: true,
  },
  sortPackageJson: false,
  // Adopt Tailwind class sorting separately from the tooling migration.
  sortTailwindcss: false,
});
