"use server";

import { checkBotId } from "botid/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { waitlistEmails } from "@/lib/db/schema";
import { authErrors, commonErrors } from "@/lib/errors/catalog";
import { recordFailure, runServerAction } from "@/lib/evlog";

const emailSchema = z.email("Introduce un email válido");

export async function joinWaitlist(email: string) {
  return await runServerAction(
    "waitlist.join",
    commonErrors.INTERNAL_ERROR,
    async (log) => {
      const verification = await checkBotId();

      if (verification.isBot) {
        return recordFailure(log, authErrors.FORBIDDEN());
      }

      emailSchema.parse(email);

      await db
        .insert(waitlistEmails)
        .values({ email })
        .onConflictDoNothing({ target: waitlistEmails.email });

      return { ok: true as const };
    }
  );
}
