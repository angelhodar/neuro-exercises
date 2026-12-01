import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import type { CSSProperties } from "react";
import { twMerge } from "tailwind-merge";
import { clientConfig } from "./config.client";

export type CSSPropertiesWithVariables = CSSProperties &
  Record<`--${string}`, string | number | undefined>;

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function createBlobUrl(blobKey: string): string {
  if (blobKey.startsWith("https://")) {
    return blobKey;
  }
  return new URL(blobKey, clientConfig.NEXT_PUBLIC_BLOB_URL).toString();
}

export function formatDate(dateString: string | Date) {
  const date = new Date(dateString);

  return date.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export async function downloadFromUrl(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to download from URL: ${response.statusText}`);
  }

  return await response.arrayBuffer();
}
