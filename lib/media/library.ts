import "server-only";

import { cosineDistance, desc, getTableColumns, gt, sql } from "drizzle-orm";
import { generateQueryEmbedding } from "@/lib/ai/embedding";
import { db } from "@/lib/db";
import { medias } from "@/lib/db/schema";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";

export async function listMedia(
  searchTerm: string | undefined,
  limit: number,
  offset: number
) {
  const log = getRequestLogger();
  const columns = getTableColumns(medias);
  const trimmed = searchTerm?.trim();
  const queryEmbedding = trimmed ? await generateQueryEmbedding(trimmed) : null;
  const similarity = queryEmbedding
    ? sql<number>`1 - (${cosineDistance(medias.embedding, queryEmbedding)})`
    : null;
  const rows = await db
    .select({ ...columns, ...(similarity ? { similarity } : {}) })
    .from(medias)
    .where(similarity ? gt(similarity, 0.3) : undefined)
    .orderBy(similarity ? desc(similarity) : desc(medias.createdAt))
    .limit(limit)
    .offset(offset);
  log.set({ resultCount: rows.length });
  return rows;
}
