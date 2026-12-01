import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned } from "@vercel/blob/client";
import type { HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/require-auth";
import { getPublicBlobCredentials } from "@/lib/storage/server";

const allowedContentTypes = ["image/*", "audio/*", "video/*"];

export async function POST(request: Request): Promise<NextResponse> {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Pass through the original SDK event; callback signature verification covers the full serialized body.
    const body = (await request.json()) as HandleUploadPresignedBody;
    // Reject anonymous upload requests even when Blob is not configured.
    // Completion callbacks remain authenticated by the SDK's signature check.
    if (body.type === "blob.generate-presigned-url") {
      await requireAuth(request.headers);
    }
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
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof AuthError
            ? error.message
            : "No se pudo procesar la subida",
      },
      { status: error instanceof AuthError ? error.status : 400 }
    );
  }
}
