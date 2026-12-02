import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned } from "@vercel/blob/client";
import type { HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth/require-auth";
import { authErrors, mediaErrors } from "@/lib/errors/catalog";
import { errorResponse, withAppRoute } from "@/lib/evlog";
import { getPublicBlobCredentials } from "@/lib/storage/server";

const allowedContentTypes = ["image/*", "audio/*", "video/*"];

export const POST = withAppRoute(
  "/api/media/upload",
  "media.upload",
  async (request, log) => {
    const parsed: unknown = await request.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || !("type" in parsed)) {
      return errorResponse(log, mediaErrors.UPLOAD_REJECTED());
    }
    // Pass through the original SDK event; callback signature verification covers the full body.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The SDK checks the event shape and signature.
    const body = parsed as HandleUploadPresignedBody;
    // Completion callbacks remain authenticated by the SDK's signature check.
    if (
      body.type === "blob.generate-presigned-url" &&
      !(await getAuthSession(request.headers, log))?.user
    ) {
      return errorResponse(log, authErrors.SESSION_REQUIRED());
    }
    try {
      const jsonResponse = await handleUploadPresigned({
        body,
        getSignedToken: async (pathname) => {
          if (
            typeof pathname !== "string" ||
            !pathname.trim() ||
            pathname.includes("*")
          ) {
            throw new Error("Invalid upload pathname");
          }
          const token = await issueSignedToken({
            ...(await getPublicBlobCredentials()),
            allowedContentTypes,
            operations: ["put"],
            pathname,
          });
          return {
            token,
            urlOptions: { addRandomSuffix: true, allowedContentTypes },
          };
        },
        request,
      });

      return NextResponse.json(jsonResponse);
    } catch {
      return errorResponse(log, mediaErrors.UPLOAD_REJECTED());
    }
  }
);
