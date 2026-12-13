export const slug = "attention";
export const files = [
  "config.tsx",
  "exercise.tsx",
  "results.tsx",
  "schema.ts",
].map((suffix) => ({
  content: Buffer.from(`// Checkpoint fixture: ${suffix}`),
  path: `app/exercises/${slug}/${slug}.${suffix}`,
}));
