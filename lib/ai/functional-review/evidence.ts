import "server-only";

import { del, get, put } from "@vercel/blob";
import { getVercelOidcToken } from "@vercel/oidc";
import type { Sandbox } from "@vercel/sandbox";
import { EVIDENCE_DIR } from "./browser-tools";
import type { FunctionalReviewReport } from "./report";
import { MAX_REVIEW_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from "./report";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);

export function hasReviewBlobConfiguration() {
  return Boolean(
    process.env.REVIEW_BLOB_STORE_ID || process.env.REVIEW_BLOB_READ_WRITE_TOKEN
  );
}

export async function getReviewBlobCredentials() {
  const token = process.env.REVIEW_BLOB_READ_WRITE_TOKEN;
  if (token && token !== process.env.BLOB_READ_WRITE_TOKEN) {
    return { token };
  }
  const storeId = process.env.REVIEW_BLOB_STORE_ID;
  return storeId ? { oidcToken: await getVercelOidcToken(), storeId } : null;
}

type BlobCredentials = NonNullable<
  Awaited<ReturnType<typeof getReviewBlobCredentials>>
>;

export async function collectReviewScreenshots(
  browser: Sandbox,
  report: FunctionalReviewReport,
  signal: AbortSignal
) {
  const ids = [
    ...new Set(
      report.checks.flatMap((check) =>
        (check.evidence ?? []).map((item) => item.artifactId)
      )
    ),
  ];
  if (ids.length > MAX_REVIEW_SCREENSHOTS) {
    throw new Error("Review references too many screenshots");
  }
  return await Promise.all(
    ids.map(async (id) => {
      const stream = await browser.readFile(
        { path: `${EVIDENCE_DIR}/${id}.png` },
        { signal }
      );
      if (!stream) {
        throw new Error("Review references a screenshot that was not captured");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const data of stream) {
        const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
        size += chunk.length;
        if (size > MAX_SCREENSHOT_BYTES) {
          throw new Error("Review screenshot exceeds the size limit");
        }
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        throw new Error("Review screenshot is not a PNG");
      }
      return { bytes, id };
    })
  );
}

export async function uploadReviewScreenshots(
  screenshots: Awaited<ReturnType<typeof collectReviewScreenshots>>,
  prefix: string,
  credentials: BlobCredentials,
  signal: AbortSignal
) {
  const paths = screenshots.map(({ id }) => `${prefix}/${id}.png`);
  const uploads = await Promise.allSettled(
    screenshots.map(async ({ id, bytes }, index) => {
      const blob = await put(paths[index], bytes, {
        ...credentials,
        abortSignal: signal,
        access: "private",
        contentType: "image/png",
      });
      return [id, blob.pathname] as const;
    })
  );
  if (uploads.some(({ status }) => status === "rejected")) {
    await removeReviewScreenshots(paths, credentials);
    throw new Error("Could not store review screenshots");
  }
  return Object.fromEntries(
    uploads.flatMap((upload) =>
      upload.status === "fulfilled" ? [upload.value] : []
    )
  );
}

export async function removeReviewScreenshots(
  paths: string[],
  credentials: BlobCredentials
) {
  if (paths.length > 0) {
    await del(paths, {
      ...credentials,
      abortSignal: AbortSignal.timeout(5000),
    }).catch(() => {
      console.error("Could not remove review screenshots after a failed write");
    });
  }
}

export async function getReviewScreenshot(path: string) {
  const credentials = await getReviewBlobCredentials();
  if (!credentials) {
    return null;
  }
  const result = await get(path, {
    ...credentials,
    access: "private",
    abortSignal: AbortSignal.timeout(12_000),
  });
  return result?.statusCode === 200 ? result.stream : null;
}
