import type { ZodType } from "zod";
import type { AppError } from "@/lib/logs/failures";

export async function parseJsonBody<Output>({
  request,
  schema,
  validationError,
}: {
  request: Request;
  schema: ZodType<Output>;
  validationError: () => AppError;
}): Promise<Output> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw validationError();
  }

  const parsed = await schema.safeParseAsync(body);
  if (!parsed.success) {
    throw validationError();
  }
  return parsed.data;
}
