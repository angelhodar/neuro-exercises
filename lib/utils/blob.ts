import { config } from "@/lib/config.client";

export function createBlobUrl(blobKey: string): string {
  if (blobKey.startsWith("https://")) {
    return blobKey;
  }
  return new URL(blobKey, config.NEXT_PUBLIC_BLOB_URL).toString();
}

export async function downloadFromUrl(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to download from URL: ${response.statusText}`);
  }

  return await response.arrayBuffer();
}
