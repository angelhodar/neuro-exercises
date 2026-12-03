import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned } from "@vercel/blob/client";
import type { HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { mediaErrors } from "@/lib/errors/catalog";
import { withAppRoute } from "@/lib/logs/request";
import { getPublicBlobCredentials } from "@/lib/storage/server";
import { parseJsonBody } from "@/lib/utils/http";

const allowedContentTypes = ["image/*", "audio/*", "video/*"];

// A refinement preserves the original event for the SDK's signature check.
const uploadEventSchema = z
  .unknown()
  .refine(
    (value) => typeof value === "object" && value !== null && "type" in value
  );

export const POST = withAppRoute(
  "media.upload",
  mediaErrors.UPLOAD_REJECTED,
  async (request) => {
    const parsed = await parseJsonBody({
      request,
      schema: uploadEventSchema,
      validationError: mediaErrors.UPLOAD_REJECTED,
    });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The SDK handles the event payload and verifies callback signatures.
    const body = parsed as HandleUploadPresignedBody;
    if (body.type === "blob.generate-presigned-url") {
      await requireAuth(request.headers);
    }

    const jsonResponse = await handleUploadPresigned({
      body,
      getSignedToken: async (pathname) => {
        // The SDK forwards the pathname from request JSON. An omitted pathname
        // or "*" requests a store-wide token rather than one scoped to a blob.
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
  }
);
