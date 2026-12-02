import { asc, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { mediaTagsView } from "@/lib/db/schema";
import { withAppRoute } from "@/lib/logs/evlog";

export const GET = withAppRoute(
  "/api/media/tags",
  "media.tags",
  async (request, log) => {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("query")?.toLowerCase();

    const where = query ? ilike(mediaTagsView.tag, `%${query}%`) : undefined;

    const tagRows = await db
      .select({ tag: mediaTagsView.tag })
      .from(mediaTagsView)
      .where(where)
      .orderBy(asc(mediaTagsView.tag))
      .limit(20);

    log.set({ resultCount: tagRows.length });
    return NextResponse.json(tagRows.map((row) => row.tag));
  }
);
