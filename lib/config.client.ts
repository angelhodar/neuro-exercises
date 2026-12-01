import { z } from "zod";

const configSchema = z
  .object({
    NEXT_PUBLIC_BLOB_URL: z.string().optional(),
  })
  .readonly();

export const config = configSchema.parse({
  // Next.js inlines direct references to public variables in browser code.
  NEXT_PUBLIC_BLOB_URL: process.env.NEXT_PUBLIC_BLOB_URL,
});
