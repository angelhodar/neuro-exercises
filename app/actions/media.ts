"use server";

import { Buffer } from "node:buffer";
import { generateImage, generateText, Output } from "ai";
import { arrayOverlaps, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { generateEmbedding } from "@/lib/ai/embedding";
import { requireAuth } from "@/lib/auth/require-auth";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { medias } from "@/lib/db/schema";
import type { Media } from "@/lib/db/schema";
import { mediaErrors } from "@/lib/errors/catalog";
import { runServerAction } from "@/lib/evlog";
import { listMedia } from "@/lib/media/library";
import { optimizeImage } from "@/lib/media/optimize";
import { searchImages as searchWebImages } from "@/lib/media/search";
import type { DownloadableImage } from "@/lib/media/search";
import type { CreateManualMediaSchema } from "@/lib/schemas/medias";
import { mediaMetadataSchema } from "@/lib/schemas/medias";
import { deleteBlobs, uploadBlob } from "@/lib/storage/server";
import { createBlobUrl, downloadFromUrl } from "@/lib/utils";

const BASE64_PREFIX_REGEX = /^data:image\/\w+;base64,/;

async function generateImageMetadata(imageUrl: string) {
  const { output } = await generateText({
    messages: [
      {
        content: [
          {
            text: "Analiza esta imagen utilizando palabras en castellano. Genera metadatos apropiados para la imagen: un nombre corto y descriptivo, una descripción de una frase y una lista de etiquetas (máximo 5) que la clasifiquen",
            type: "text",
          },
          {
            image: new URL(imageUrl),
            type: "image",
          },
        ],
        role: "user",
      },
    ],
    model: config.AI_METADATA_MODEL,
    output: Output.object({ schema: mediaMetadataSchema }),
  });

  if (!output) {
    throw new Error("Failed to generate image metadata");
  }

  return output;
}

async function generateOptimizedImage(
  prompt: string,
  sourceImage?: Buffer
): Promise<Buffer> {
  const imagePrompt = sourceImage
    ? { images: [sourceImage], text: prompt }
    : `Generate an image of "${prompt}", clear and simple, centered, white background`;

  const { images } = await generateImage({
    model: config.AI_IMAGE_MODEL,
    prompt: imagePrompt,
    size: "512x512",
  });

  const [image] = images;
  if (!image) {
    throw new Error("Error generating image");
  }

  return await optimizeImage(Buffer.from(image.uint8Array));
}

async function uploadAndInsertMedia(
  imageBuffer: Buffer,
  prompt: string,
  authorId: string,
  derivedFrom?: number
) {
  const blob = await uploadBlob(
    `library/${crypto.randomUUID()}.webp`,
    imageBuffer
  );

  const metadata = await generateImageMetadata(blob.url);
  const embedding = metadata.description
    ? await generateEmbedding(metadata.description)
    : undefined;

  await db.insert(medias).values({
    authorId,
    blobKey: blob.pathname,
    derivedFrom: derivedFrom ?? null,
    description: metadata.description,
    embedding,
    metadata: { model: config.AI_IMAGE_MODEL, prompt },
    mimeType: "image/webp",
    name:
      metadata.name.charAt(0).toUpperCase() +
      metadata.name.slice(1).toLowerCase(),
    tags: metadata.tags.map((tag) => tag.toLowerCase()),
    thumbnailKey: null,
  });
}

export async function getMedias(searchTerm?: string, limit = 20, offset = 0) {
  return await runServerAction(
    "media.list",
    mediaErrors.SEARCH_FAILED,
    async (log) => ({
      data: await listMedia(searchTerm, limit, offset, log),
      ok: true as const,
    })
  );
}

export async function getMediasByTags(tags: string[]): Promise<Media[]> {
  if (tags.length === 0) {
    return [];
  }

  return await db.query.medias.findMany({
    where: arrayOverlaps(medias.tags, tags),
  });
}

export async function generateDerivedMedia(media: Media, prompt: string) {
  return await runServerAction(
    "media.derive",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const sourceImage = await fetch(createBlobUrl(media.blobKey))
        .then((r) => r.arrayBuffer())
        .then((b) => Buffer.from(b));

      const optimized = await generateOptimizedImage(prompt, sourceImage);
      await uploadAndInsertMedia(optimized, prompt, user.id, media.id);

      revalidatePath("/dashboard/media");
      return { ok: true as const };
    }
  );
}

export async function generateMediaFromPrompt(prompt: string) {
  return await runServerAction(
    "media.generate",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);
      const optimized = await generateOptimizedImage(prompt);
      await uploadAndInsertMedia(optimized, prompt, user.id);
      revalidatePath("/dashboard/media");
      return { ok: true as const };
    }
  );
}

export async function uploadManualMedia(data: CreateManualMediaSchema) {
  return await runServerAction(
    "media.create",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);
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
}

export async function deleteMedia(media: Media) {
  return await runServerAction(
    "media.delete",
    mediaErrors.OPERATION_FAILED,
    async () => {
      const blobKeys = [media.blobKey, media.thumbnailKey].flatMap((key) =>
        key ? [key] : []
      );

      await db.delete(medias).where(eq(medias.id, media.id));
      await deleteBlobs(blobKeys);

      revalidatePath("/dashboard/medias");
      return { ok: true as const };
    }
  );
}

export async function searchImages(query: string, numResults?: number) {
  return await runServerAction(
    "media.web_search",
    mediaErrors.SEARCH_FAILED,
    async () => ({
      data: await searchWebImages(query, numResults),
      ok: true as const,
    })
  );
}

export async function transferImagesToLibrary(images: DownloadableImage[]) {
  return await runServerAction(
    "media.transfer",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const results = await Promise.all(
        images.map(async (image) => {
          try {
            const [metadata, imageBuffer] = await Promise.all([
              generateImageMetadata(image.imageUrl),
              downloadFromUrl(image.imageUrl).then((arrayBuffer) =>
                optimizeImage(Buffer.from(arrayBuffer))
              ),
            ]);

            const fileName = `library/${crypto.randomUUID()}.webp`;
            const blob = await uploadBlob(fileName, imageBuffer);

            const embedding = metadata.description
              ? await generateEmbedding(metadata.description)
              : undefined;

            await db.insert(medias).values({
              authorId: user.id,
              blobKey: blob.pathname,
              description: metadata.description,
              embedding,
              metadata: { originalImageUrl: image.imageUrl },
              mimeType: "image/webp",
              name:
                metadata.name.charAt(0).toUpperCase() +
                metadata.name.slice(1).toLowerCase(),
              tags: metadata.tags.map((tag) => tag.toLowerCase()),
            });

            return { name: metadata.name, success: true, url: blob.url };
          } catch {
            return {
              code: mediaErrors.OPERATION_FAILED.code,
              name: image.title,
              success: false,
            };
          }
        })
      );

      const failureCount = results.filter((result) => !result.success).length;
      log.set({ failureCount, imageCount: results.length });
      if (failureCount > 0) {
        log.set({
          errorCode: mediaErrors.OPERATION_FAILED.code,
          outcome: failureCount === results.length ? "failed" : "partial",
        });
      }
      revalidatePath("/dashboard/media");
      return { data: results, ok: true as const };
    }
  );
}

export async function generateImagePreview(
  prompt: string,
  sourceImageBase64?: string
) {
  return await runServerAction(
    "media.preview",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      await requireAuth(undefined, log);

      const sourceBuffer = sourceImageBase64
        ? Buffer.from(
            sourceImageBase64.replace(BASE64_PREFIX_REGEX, ""),
            "base64"
          )
        : undefined;

      const optimized = await generateOptimizedImage(prompt, sourceBuffer);
      return {
        imageBase64: `data:image/webp;base64,${optimized.toString("base64")}`,
        ok: true as const,
      };
    }
  );
}

export async function commitGeneratedImage(
  imageBase64: string,
  prompt: string,
  derivedFrom?: number
) {
  return await runServerAction(
    "media.commit",
    mediaErrors.OPERATION_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const buffer = Buffer.from(
        imageBase64.replace(BASE64_PREFIX_REGEX, ""),
        "base64"
      );

      await uploadAndInsertMedia(buffer, prompt, user.id, derivedFrom);
      revalidatePath("/dashboard/media");
      return { ok: true as const };
    }
  );
}
