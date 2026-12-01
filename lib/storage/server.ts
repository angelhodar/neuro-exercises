import { del, put } from "@vercel/blob";
import { getVercelOidcToken } from "@vercel/oidc";
import { config } from "@/lib/config";

interface UploadBlobOptions {
  access?: "public";
  addRandomSuffix?: boolean;
}

interface UploadBlobResult {
  pathname: string;
  url: string;
}

export async function getPublicBlobCredentials() {
  const storeId = config.BLOB_STORE_ID;
  if (!storeId) {
    throw new Error("BLOB_STORE_ID is required for public Blob storage");
  }
  return { oidcToken: await getVercelOidcToken(), storeId };
}

export async function uploadBlob(
  fileName: string,
  data: Buffer | File | ArrayBuffer,
  options: UploadBlobOptions = {}
): Promise<UploadBlobResult> {
  const { access = "public", addRandomSuffix = true } = options;

  try {
    const blob = await put(fileName, data, {
      ...(await getPublicBlobCredentials()),
      access,
      addRandomSuffix,
    });

    return {
      pathname: blob.pathname,
      url: blob.url,
    };
  } catch (error) {
    console.error("Error uploading blob:", error);
    throw new Error(`Failed to upload ${fileName}`, { cause: error });
  }
}

export async function uploadBlobPathname(
  fileName: string,
  data: Buffer | File | ArrayBuffer,
  options: UploadBlobOptions = {}
): Promise<string> {
  const result = await uploadBlob(fileName, data, options);
  return result.pathname;
}

export async function deleteBlobs(pathnames: string | string[]): Promise<void> {
  try {
    const pathsToDelete = Array.isArray(pathnames) ? pathnames : [pathnames];

    const validPaths = pathsToDelete.filter(
      (path) => path && typeof path === "string"
    );

    if (validPaths.length === 0) {
      console.warn("No valid pathnames provided for deletion");
      return;
    }

    await del(validPaths, await getPublicBlobCredentials());
  } catch (error) {
    console.error("Error deleting blobs:", error);
    throw new Error(
      `Failed to delete blobs: ${Array.isArray(pathnames) ? pathnames.join(", ") : pathnames}`,
      { cause: error }
    );
  }
}
