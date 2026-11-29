"use client";

import { useEffect, useState } from "react";
import type { ClientAssets } from "@/app/exercises/assets";
import { loadClientAssets } from "@/app/exercises/client-loader";

export type { ClientAssets } from "@/app/exercises/assets";

interface LoadResult {
  slug: string;
  assets: ClientAssets | null;
  error: string | null;
}

export function useExerciseAssetsLoader(slug: string) {
  const [result, setResult] = useState<LoadResult | null>(null);

  useEffect(() => {
    if (!slug) {
      return;
    }

    let cancelled = false;
    async function loadAssets() {
      try {
        const assets = await loadClientAssets(slug);
        if (!cancelled) {
          setResult({
            assets,
            error: assets
              ? null
              : `Failed to load assets for exercise: ${slug}`,
            slug,
          });
        }
      } catch (loadError) {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : String(loadError);
          setResult({
            assets: null,
            error: `Error loading assets: ${message}`,
            slug,
          });
        }
      }
    }

    void loadAssets();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const currentResult = result?.slug === slug ? result : null;
  return {
    assets: currentResult?.assets ?? null,
    error: currentResult?.error ?? null,
    isLoading: Boolean(slug) && !currentResult,
  };
}
