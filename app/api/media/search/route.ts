import { NextResponse } from "next/server";
import { withAppRoute } from "@/lib/logs/evlog";
import { listMedia } from "@/lib/media/library";

export const GET = withAppRoute(
  "/api/media/search",
  "media.search",
  async (request, log) => {
    const { searchParams } = new URL(request.url);

    const query = searchParams.get("q");
    const limit = Number.parseInt(searchParams.get("limit") || "20", 10);

    if (!query || query.trim().length === 0) {
      return NextResponse.json({ media: [], success: true });
    }

    const media = await listMedia(query.trim(), limit, 0, log);

    return NextResponse.json({
      media,
      success: true,
    });
  }
);
