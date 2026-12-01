import { uploadPresigned } from "@vercel/blob/client";
import { extension as mimeExtension } from "mime-types";

export async function uploadBlobFromFile(file: File, folder = "library") {
  const ext = mimeExtension(file.type);
  const fileName = `${folder}/${crypto.randomUUID()}.${ext}`;
  return await uploadPresigned(fileName, file, {
    access: "public",
    handleUploadUrl: "/api/media/upload",
    multipart: true,
  });
}
