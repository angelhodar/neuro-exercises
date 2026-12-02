import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { exerciseHasAssets } from "@/app/exercises/loader";

const EXERCISES_DIR = path.join(process.cwd(), "app/exercises");
const IGNORED_DIRS = new Set(["[slug]"]);

function getExerciseDirectories(): string[] {
  return readdirSync(EXERCISES_DIR).filter((entry) => {
    if (
      IGNORED_DIRS.has(entry) ||
      entry.startsWith(".") ||
      entry.endsWith(".ts") ||
      entry.endsWith(".tsx")
    ) {
      return false;
    }
    const fullPath = path.join(EXERCISES_DIR, entry);
    return statSync(fullPath).isDirectory();
  });
}

export async function getImplementedExerciseSlugs(): Promise<string[]> {
  const dirs = getExerciseDirectories();
  const checks = await Promise.all(
    dirs.map(async (slug) => ({
      hasAssets: await exerciseHasAssets(slug),
      slug,
    }))
  );
  return checks.filter((c) => c.hasAssets).map((c) => c.slug);
}
