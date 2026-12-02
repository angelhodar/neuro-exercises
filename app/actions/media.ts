"use server";

import { arrayOverlaps, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { generateEmbedding } from "@/lib/ai/embedding";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { medias } from "@/lib/db/schema";
import type { Media } from "@/lib/db/schema";
import { mediaErrors } from "@/lib/errors/catalog";
import { withEvlogServerAction } from "@/lib/logs/server-action";
import { listMedia } from "@/lib/media/library";
import { searchImages as searchWebImages } from "@/lib/media/search";
import type { CreateManualMediaSchema } from "@/lib/schemas/medias";
import { deleteBlobs } from "@/lib/storage/server";

export const getMedias = withEvlogServerAction(
  "media.list",
  mediaErrors.SEARCH_FAILED,
  async (searchTerm?: string, limit?: number, offset?: number) => ({
    data: await listMedia(searchTerm, limit ?? 20, offset ?? 0),
    ok: true as const,
  })
);

export async function getMediasByTags(tags: string[]): Promise<Media[]> {
  if (tags.length === 0) {
    return [];
  }

  return await db.query.medias.findMany({
    where: arrayOverlaps(medias.tags, tags),
  });
}

export const uploadManualMedia = withEvlogServerAction(
  "media.create",
  mediaErrors.OPERATION_FAILED,
  async (data: CreateManualMediaSchema) => {
    const user = await requireAuth();
    const { fileKey, ...rest } = data;

    const embedding = rest.description
      ? await generateEmbedding(rest.description)
      : undefined;

    await db.insert(medias).values({
      ...rest,
      authorId: user.id,
      blobKey: fileKey,
      embedding,
      tags: rest.tags.map((tag) => tag.toLowerCase()),
    });

    revalidatePath("/dashboard/medias");
    return { ok: true as const };
  }
);

export const deleteMedia = withEvlogServerAction(
  "media.delete",
  mediaErrors.OPERATION_FAILED,
  async (media: Media) => {
    const blobKeys = [media.blobKey, media.thumbnailKey].flatMap((key) =>
      key ? [key] : []
    );

    await db.delete(medias).where(eq(medias.id, media.id));
    await deleteBlobs(blobKeys);

    revalidatePath("/dashboard/medias");
    return { ok: true as const };
  }
);

export const searchImages = withEvlogServerAction(
  "media.web_search",
  mediaErrors.SEARCH_FAILED,
  async (query: string, numResults?: number) => ({
    data: await searchWebImages(query, numResults),
    ok: true as const,
  })
);
