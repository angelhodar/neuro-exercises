"use client";

import { useEffect, useState } from "react";
import type { ClientAssets } from "@/app/exercises/assets";
import { loadClientAssets } from "@/app/exercises/client-loader";

export type { ClientAssets } from "@/app/exercises/assets";

export function useExerciseAssetsLoader(slug: string) {
  const [assets, setAssets] = useState<ClientAssets | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) {
      return;
    }

    setIsLoading(true);
    setError(null);

    async function loadAssets() {
      try {
        const loadedAssets = await loadClientAssets(slug);
        if (loadedAssets) {
          setAssets(loadedAssets);
        } else {
          setError(`Failed to load assets for exercise: ${slug}`);
        }
      } catch (loadError) {
        const message =
          loadError instanceof Error ? loadError.message : String(loadError);
        setError(`Error loading assets: ${message}`);
      } finally {
        setIsLoading(false);
      }
    }

    void loadAssets();
  }, [slug]);

  return {
    assets,
    error,
    isLoading,
  };
}
