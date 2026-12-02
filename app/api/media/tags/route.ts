import { asc, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { mediaTagsView } from "@/lib/db/schema";
import { useLogger } from "@/lib/logs/evlog";
import { withAppRoute } from "@/lib/logs/request";

export const GET = withAppRoute("media.tags", async (request) => {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("query")?.toLowerCase();

  const where = query ? ilike(mediaTagsView.tag, `%${query}%`) : undefined;

  const tagRows = await db
    .select({ tag: mediaTagsView.tag })
    .from(mediaTagsView)
    .where(where)
    .orderBy(asc(mediaTagsView.tag))
    .limit(20);

  useLogger().set({ resultCount: tagRows.length });
  return NextResponse.json(tagRows.map((row) => row.tag));
});
