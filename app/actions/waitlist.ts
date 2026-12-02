"use server";

import { checkBotId } from "botid/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { waitlistEmails } from "@/lib/db/schema";
import { authErrors, commonErrors } from "@/lib/errors/catalog";
import { recordFailure } from "@/lib/logs/failures";
import { withEvlogServerAction } from "@/lib/logs/server-action";

const emailSchema = z.email("Introduce un email válido");

export const joinWaitlist = withEvlogServerAction(
  "waitlist.join",
  commonErrors.INTERNAL_ERROR,
  async (email: string) => {
    const verification = await checkBotId();

    if (verification.isBot) {
      return recordFailure(authErrors.FORBIDDEN());
    }

    emailSchema.parse(email);

    await db
      .insert(waitlistEmails)
      .values({ email })
      .onConflictDoNothing({ target: waitlistEmails.email });

    return { ok: true as const };
  }
);
