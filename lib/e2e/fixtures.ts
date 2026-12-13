import { createHmac } from "node:crypto";
import { z } from "zod";
import { selectableMediaSchema } from "@/lib/schemas/medias";

export const e2eRunSchema = z.object({ runId: z.uuid() }).strict();
export const e2eSetupRequestSchema = e2eRunSchema.extend({
  withDraft: z.boolean().optional(),
  withMedia: z.boolean().optional(),
});
export type E2ESetupOptions = Omit<
  z.infer<typeof e2eSetupRequestSchema>,
  "runId"
>;

const identitySchema = z.object({
  email: z.email(),
  id: z.string(),
  name: z.string(),
  password: z.string(),
});
export const e2eSetupSchema = z.object({
  media: z.array(selectableMediaSchema).length(3).optional(),
  professional: identitySchema,
  runId: z.uuid(),
  stranger: identitySchema,
});

export function e2eIdentities(runId: string, namespace: string, token: string) {
  const identity = (slot: "professional" | "stranger") => {
    const derive = (purpose: string) =>
      createHmac("sha256", token)
        .update(`${namespace}:${runId}:${slot}:${purpose}`)
        .digest("hex");
    const id = `e2e-${derive("identity")}`;
    return {
      email: `${id}@example.invalid`,
      id,
      name:
        slot === "professional"
          ? "Synthetic professional"
          : "Synthetic stranger",
      password: derive("password"),
    };
  };
  return {
    professional: identity("professional"),
    stranger: identity("stranger"),
  };
}
