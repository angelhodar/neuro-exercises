import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth/auth.server";
import { withAppRoute } from "@/lib/logs/request";

const handler = toNextJsHandler(auth.handler);

export const GET = withAppRoute("auth.get", handler.GET);
export const POST = withAppRoute("auth.post", handler.POST);
