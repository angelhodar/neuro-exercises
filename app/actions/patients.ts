"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/actions/users";
import { getAuthSession, requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import {
  patientInsertSchema,
  patientSessionInsertSchema,
  patientSessions,
  patientSessionUpdateSchema,
  patients,
  patientTestInsertSchema,
  patientTests,
  patientTestUpdateSchema,
  patientUpdateSchema,
} from "@/lib/db/schema";
import type {
  NewPatient,
  NewPatientSession,
  NewPatientTest,
} from "@/lib/db/schema";
import { authErrors, patientErrors } from "@/lib/errors/catalog";
import { recordFailure, runServerAction } from "@/lib/evlog";

const patientInputSchema = patientInsertSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  updatedAt: true,
});
const patientEditSchema = patientUpdateSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  updatedAt: true,
});
const sessionInputSchema = patientSessionInsertSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  updatedAt: true,
});
const sessionEditSchema = patientSessionUpdateSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  patientId: true,
  updatedAt: true,
});
const testInputSchema = patientTestInsertSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  updatedAt: true,
});
const testEditSchema = patientTestUpdateSchema.omit({
  createdAt: true,
  creatorId: true,
  id: true,
  patientId: true,
  updatedAt: true,
});

async function assertPatientAccess(patientId: number, userId: string) {
  const patient = await db.query.patients.findFirst({
    columns: { id: true },
    where: and(eq(patients.id, patientId), eq(patients.creatorId, userId)),
  });
  if (!patient) {
    throw patientErrors.NOT_FOUND();
  }
}

async function assertSessionAccess(
  sessionId: number | null | undefined,
  patientId: number,
  userId: string
) {
  if (sessionId === null || sessionId === undefined) {
    return;
  }
  const session = await db.query.patientSessions.findFirst({
    columns: { id: true },
    where: and(
      eq(patientSessions.id, sessionId),
      eq(patientSessions.patientId, patientId),
      eq(patientSessions.creatorId, userId)
    ),
  });
  if (!session) {
    throw patientErrors.SESSION_NOT_FOUND();
  }
}

// --- Patients ---

export async function getPatients() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return [];
    }

    return await db.query.patients.findMany({
      orderBy: desc(patients.createdAt),
      where: eq(patients.creatorId, user.id),
    });
  } catch {
    console.error("Patient list unavailable");
    return [];
  }
}

export async function getPatientById(id: number) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return null;
    }

    return await db.query.patients.findFirst({
      where: and(eq(patients.id, id), eq(patients.creatorId, user.id)),
      with: {
        patientSessions: {
          orderBy: desc(patientSessions.date),
        },
        patientTests: {
          orderBy: desc(patientTests.date),
        },
      },
    });
  } catch {
    console.error("Patient record unavailable");
    return null;
  }
}

export async function createPatient(
  data: Omit<NewPatient, "id" | "creatorId" | "createdAt" | "updatedAt">
) {
  return await runServerAction(
    "patient.create",
    patientErrors.CREATE_FAILED,
    async (log) => {
      const session = await getAuthSession(undefined, log);
      if (!session?.user) {
        return recordFailure(log, authErrors.SESSION_REQUIRED());
      }

      const input = patientInputSchema.safeParse(data);
      if (!input.success) {
        return recordFailure(log, patientErrors.INVALID_INPUT());
      }

      const [newPatient] = await db
        .insert(patients)
        .values({ ...input.data, creatorId: session.user.id })
        .returning();

      if (!newPatient) {
        return recordFailure(log, patientErrors.CREATE_FAILED());
      }
      revalidatePath("/dashboard/patients");
      return { data: newPatient, ok: true as const };
    }
  );
}

export async function updatePatient(
  id: number,
  data: Partial<
    Omit<NewPatient, "id" | "creatorId" | "createdAt" | "updatedAt">
  >
) {
  return await runServerAction(
    "patient.update",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const [updated] = await db
        .update(patients)
        .set(patientEditSchema.parse(data))
        .where(and(eq(patients.id, id), eq(patients.creatorId, user.id)))
        .returning();

      if (!updated) {
        return recordFailure(log, patientErrors.NOT_FOUND());
      }

      revalidatePath("/dashboard/patients");
      revalidatePath(`/dashboard/patients/${id}`);
      return { data: updated, ok: true as const };
    }
  );
}

export async function deletePatient(id: number) {
  return await runServerAction(
    "patient.delete",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const [deleted] = await db
        .delete(patients)
        .where(and(eq(patients.id, id), eq(patients.creatorId, user.id)))
        .returning({ id: patients.id });
      if (!deleted) {
        return recordFailure(log, patientErrors.NOT_FOUND());
      }

      revalidatePath("/dashboard/patients");
      return { ok: true as const };
    }
  );
}

// --- Patient Sessions ---

export async function createPatientSession(
  data: Omit<NewPatientSession, "id" | "creatorId" | "createdAt" | "updatedAt">
) {
  return await runServerAction(
    "patient.session_create",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const input = sessionInputSchema.parse(data);
      await assertPatientAccess(input.patientId, user.id);
      const [newSession] = await db
        .insert(patientSessions)
        .values({ ...input, creatorId: user.id })
        .returning();

      revalidatePath(`/dashboard/patients/${data.patientId}`);
      return { data: newSession, ok: true as const };
    }
  );
}

export async function updatePatientSession(
  id: number,
  patientId: number,
  data: Partial<
    Omit<NewPatientSession, "id" | "creatorId" | "createdAt" | "updatedAt">
  >
) {
  return await runServerAction(
    "patient.session_update",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      await assertPatientAccess(patientId, user.id);
      const [updated] = await db
        .update(patientSessions)
        .set(sessionEditSchema.parse(data))
        .where(
          and(
            eq(patientSessions.id, id),
            eq(patientSessions.patientId, patientId),
            eq(patientSessions.creatorId, user.id)
          )
        )
        .returning();

      if (!updated) {
        return recordFailure(log, patientErrors.SESSION_NOT_FOUND());
      }

      revalidatePath(`/dashboard/patients/${patientId}`);
      return { data: updated, ok: true as const };
    }
  );
}

export async function deletePatientSession(id: number, patientId: number) {
  return await runServerAction(
    "patient.session_delete",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      await assertPatientAccess(patientId, user.id);
      const [deleted] = await db
        .delete(patientSessions)
        .where(
          and(
            eq(patientSessions.id, id),
            eq(patientSessions.patientId, patientId),
            eq(patientSessions.creatorId, user.id)
          )
        )
        .returning({ id: patientSessions.id });
      if (!deleted) {
        return recordFailure(log, patientErrors.SESSION_NOT_FOUND());
      }

      revalidatePath(`/dashboard/patients/${patientId}`);
      return { ok: true as const };
    }
  );
}

// --- Patient Tests ---

export async function createPatientTest(
  data: Omit<NewPatientTest, "id" | "creatorId" | "createdAt" | "updatedAt">
) {
  return await runServerAction(
    "patient.test_create",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const input = testInputSchema.parse(data);
      await assertPatientAccess(input.patientId, user.id);
      await assertSessionAccess(input.sessionId, input.patientId, user.id);
      const [newTest] = await db
        .insert(patientTests)
        .values({ ...input, creatorId: user.id })
        .returning();

      revalidatePath(`/dashboard/patients/${data.patientId}`);
      return { data: newTest, ok: true as const };
    }
  );
}

export async function updatePatientTest(
  id: number,
  patientId: number,
  data: Partial<
    Omit<NewPatientTest, "id" | "creatorId" | "createdAt" | "updatedAt">
  >
) {
  return await runServerAction(
    "patient.test_update",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const input = testEditSchema.parse(data);
      await assertPatientAccess(patientId, user.id);
      await assertSessionAccess(input.sessionId, patientId, user.id);
      const [updated] = await db
        .update(patientTests)
        .set(input)
        .where(
          and(
            eq(patientTests.id, id),
            eq(patientTests.patientId, patientId),
            eq(patientTests.creatorId, user.id)
          )
        )
        .returning();

      if (!updated) {
        return recordFailure(log, patientErrors.TEST_NOT_FOUND());
      }

      revalidatePath(`/dashboard/patients/${patientId}`);
      return { data: updated, ok: true as const };
    }
  );
}

export async function deletePatientTest(id: number, patientId: number) {
  return await runServerAction(
    "patient.test_delete",
    patientErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      await assertPatientAccess(patientId, user.id);
      const [deleted] = await db
        .delete(patientTests)
        .where(
          and(
            eq(patientTests.id, id),
            eq(patientTests.patientId, patientId),
            eq(patientTests.creatorId, user.id)
          )
        )
        .returning({ id: patientTests.id });
      if (!deleted) {
        return recordFailure(log, patientErrors.TEST_NOT_FOUND());
      }

      revalidatePath(`/dashboard/patients/${patientId}`);
      return { ok: true as const };
    }
  );
}
