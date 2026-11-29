import { createHmac } from "node:crypto";
import { z } from "zod";

export const e2eRunSchema = z.object({ runId: z.uuid() }).strict();

const identitySchema = z.object({
  email: z.email(),
  id: z.string(),
  name: z.string(),
  password: z.string(),
});
export const e2eSetupSchema = z.object({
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
