import { z } from "zod";
import { config } from "@/lib/config";

export interface DownloadableImage {
  imageHeight: number;
  imageUrl: string;
  imageWidth: number;
  title: string;
}

const imageResultSchema = z.looseObject({
  creator: z.string().optional(),
  credit: z.string().optional(),
  domain: z.string().optional(),
  googleUrl: z.string().optional(),
  imageHeight: z.number(),
  imageUrl: z.string(),
  imageWidth: z.number(),
  link: z.string().optional(),
  position: z.number(),
  source: z.string(),
  thumbnailHeight: z.number().optional(),
  thumbnailUrl: z.string(),
  thumbnailWidth: z.number().optional(),
  title: z.string(),
});

const searchResponseSchema = z.looseObject({
  images: z.array(imageResultSchema),
});

export type ImageResult = z.infer<typeof imageResultSchema>;
export type SearchResponse = z.infer<typeof searchResponseSchema>;

export async function searchImages(
  query: string,
  numResults = 10
): Promise<SearchResponse> {
  try {
    const response = await fetch("https://google.serper.dev/images", {
      body: JSON.stringify({
        gl: "es",
        hl: "es",
        num: numResults,
        q: query,
      }),
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": config.SERPER_API_KEY ?? "",
      },
      method: "POST",
    });

    if (!response.ok) {
      throw new Error("Failed to search images");
    }

    return searchResponseSchema.parse(await response.json());
  } catch (error) {
    console.error("Error searching images:", error);
    throw new Error("Error searching images", { cause: error });
  }
}
