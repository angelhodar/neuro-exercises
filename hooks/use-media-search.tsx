"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { selectableMediaSchema } from "@/lib/schemas/medias";
import type { SelectableMediaSchema } from "@/lib/schemas/medias";

const searchResponseSchema = z.object({
  media: z.array(selectableMediaSchema),
});

const searchMedia = async (query: string): Promise<SelectableMediaSchema[]> => {
  const response = await fetch(
    `/api/media/search?q=${encodeURIComponent(query)}&limit=20`
  );

  if (!response.ok) {
    throw new Error("Error while searching for media");
  }

  const data = searchResponseSchema.parse(await response.json());

  return data.media;
};

export function useMediaSearch(searchTerm: string, enabled = true) {
  return useQuery({
    enabled: enabled && searchTerm.trim().length > 0,
    queryFn: () => searchMedia(searchTerm),
    queryKey: ["media", "search", searchTerm],
  });
}
