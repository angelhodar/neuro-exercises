import { NextResponse } from "next/server";
import { withAppRoute } from "@/lib/logs/request";
import { listMedia } from "@/lib/media/library";

export const GET = withAppRoute("media.search", async (request) => {
  const { searchParams } = new URL(request.url);

  const query = searchParams.get("q");
  const limit = Number.parseInt(searchParams.get("limit") || "20", 10);

  if (!query || query.trim().length === 0) {
    return NextResponse.json({ media: [], success: true });
  }

  const media = await listMedia(query.trim(), limit, 0);

  return NextResponse.json({
    media,
    success: true,
  });
});
