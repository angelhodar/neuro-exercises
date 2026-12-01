"use server";

import { Buffer } from "node:buffer";
import { generateImage, generateText, Output } from "ai";
import {
  arrayOverlaps,
  cosineDistance,
  desc,
  eq,
  getTableColumns,
  gt,
  sql,
} from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { generateEmbedding, generateQueryEmbedding } from "@/lib/ai/embedding";
import { translatePromptToEnglish } from "@/lib/ai/translate";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { medias } from "@/lib/db/schema";
import type { Media } from "@/lib/db/schema";
import { optimizeImage } from "@/lib/media/optimize";
import { searchImages as searchImagesFromSerper } from "@/lib/media/serper";
import type { DownloadableImage } from "@/lib/media/serper";
import type { CreateManualMediaSchema } from "@/lib/schemas/medias";
import { mediaMetadataSchema } from "@/lib/schemas/medias";
import { deleteBlobs, uploadBlob } from "@/lib/storage/server";
import { createBlobUrl, downloadFromUrl } from "@/lib/utils";

const IMAGE_MODEL = "spacexai/grok-imagine-image-2.0";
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
    model: "google/gemini-3.8-flash",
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
  const translatedPrompt = await translatePromptToEnglish(prompt);

  const imagePrompt = sourceImage
    ? { images: [sourceImage], text: translatedPrompt }
    : `Generate an image of ${translatedPrompt.toLowerCase()}, clear and simple, centered, white background`;

  const { images } = await generateImage({
    model: IMAGE_MODEL,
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
    metadata: { model: IMAGE_MODEL, prompt },
    mimeType: "image/webp",
    name:
      metadata.name.charAt(0).toUpperCase() +
      metadata.name.slice(1).toLowerCase(),
    tags: metadata.tags.map((tag) => tag.toLowerCase()),
    thumbnailKey: null,
  });
}

export async function getMedias(searchTerm?: string, limit = 20, offset = 0) {
  const columns = getTableColumns(medias);
  const trimmed = searchTerm?.trim();

  const queryEmbedding = trimmed ? await generateQueryEmbedding(trimmed) : null;

  const similarity = queryEmbedding
    ? sql<number>`1 - (${cosineDistance(medias.embedding, queryEmbedding)})`
    : null;

  return await db
    .select({ ...columns, ...(similarity ? { similarity } : {}) })
    .from(medias)
    .where(similarity ? gt(similarity, 0.3) : undefined)
    .orderBy(similarity ? desc(similarity) : desc(medias.createdAt))
    .limit(limit)
    .offset(offset);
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
  const user = await requireAuth();

  const sourceImage = await fetch(createBlobUrl(media.blobKey))
    .then((r) => r.arrayBuffer())
    .then((b) => Buffer.from(b));

  const optimized = await generateOptimizedImage(prompt, sourceImage);
  await uploadAndInsertMedia(optimized, prompt, user.id, media.id);

  revalidatePath("/dashboard/media");
}

export async function generateMediaFromPrompt(prompt: string) {
  const user = await requireAuth();
  const optimized = await generateOptimizedImage(prompt);
  await uploadAndInsertMedia(optimized, prompt, user.id);
  revalidatePath("/dashboard/media");
}

export async function uploadManualMedia(data: CreateManualMediaSchema) {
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
}

export async function deleteMedia(media: Media) {
  const blobKeys = [media.blobKey, media.thumbnailKey].flatMap((key) =>
    key ? [key] : []
  );

  await db.delete(medias).where(eq(medias.id, media.id));
  await deleteBlobs(blobKeys);

  revalidatePath("/dashboard/medias");
}

export async function searchImages(query: string, numResults?: number) {
  return await searchImagesFromSerper(query, numResults);
}

export async function transferImagesToLibrary(images: DownloadableImage[]) {
  const user = await requireAuth();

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
      } catch (error) {
        console.error(`Error processing image ${image.title}:`, error);
        return {
          error: error instanceof Error ? error.message : "Unknown error",
          name: image.title,
          success: false,
        };
      }
    })
  );

  revalidatePath("/dashboard/media");
  return results;
}

export async function generateImagePreview(
  prompt: string,
  sourceImageBase64?: string
) {
  await requireAuth();

  const sourceBuffer = sourceImageBase64
    ? Buffer.from(sourceImageBase64.replace(BASE64_PREFIX_REGEX, ""), "base64")
    : undefined;

  const optimized = await generateOptimizedImage(prompt, sourceBuffer);
  return {
    imageBase64: `data:image/webp;base64,${optimized.toString("base64")}`,
  };
}

export async function commitGeneratedImage(
  imageBase64: string,
  prompt: string,
  derivedFrom?: number
) {
  const user = await requireAuth();

  const buffer = Buffer.from(
    imageBase64.replace(BASE64_PREFIX_REGEX, ""),
    "base64"
  );

  await uploadAndInsertMedia(buffer, prompt, user.id, derivedFrom);
  revalidatePath("/dashboard/media");
}
