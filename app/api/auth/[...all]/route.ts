import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth/auth.server";
import { withAppRoute } from "@/lib/logs/evlog";

const handler = toNextJsHandler(auth.handler);

export const GET = withAppRoute("/api/auth/[...all]", "auth.get", handler.GET);
export const POST = withAppRoute(
  "/api/auth/[...all]",
  "auth.post",
  handler.POST
);
