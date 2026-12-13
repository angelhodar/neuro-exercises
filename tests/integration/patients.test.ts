import assert from "node:assert/strict";
import { test } from "node:test";

import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("anonymous patient mutations are denied and reads retain their fallbacks", async () => {
  const { setRequestCookie } = authFixture();
  const patientsActions = await import("@/app/actions/patients");

  setRequestCookie();
  assert.deepEqual(await patientsActions.getPatients(), []);
  assert.equal(await patientsActions.getPatientById(1), null);
  const creation = await patientsActions.createPatient({
    firstName: "Private",
    lastName: "Patient",
  });
  assert.equal(creation.ok, false);
  assert.equal(creation.error.code, "auth.SESSION_REQUIRED");
  const mutations = [
    () => patientsActions.updatePatient(1, { firstName: "Changed" }),
    () => patientsActions.deletePatient(1),
    () =>
      patientsActions.createPatientSession({
        discipline: "speech",
        patientId: 1,
        type: "therapy",
      }),
    () =>
      patientsActions.updatePatientSession(1, 1, { observations: "Changed" }),
    () => patientsActions.deletePatientSession(1, 1),
    () =>
      patientsActions.createPatientTest({
        evaluatedProcess: "memory",
        patientId: 1,
      }),
    () => patientsActions.updatePatientTest(1, 1, { score: "Changed" }),
    () => patientsActions.deletePatientTest(1, 1),
  ];
  await Promise.all(
    mutations.map(async (mutate) => {
      const result = await mutate();
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "auth.SESSION_REQUIRED");
    })
  );
});

test("patient data and child records cannot be accessed or mutated by another user", async () => {
  const { setRequestCookie, database, ownerCookie, memberCookie } =
    authFixture();
  const patientsActions = await import("@/app/actions/patients");

  setRequestCookie(ownerCookie);
  const creation = await patientsActions.createPatient({
    firstName: "Private",
    lastName: "Patient",
  });
  assert.ok(creation.ok);
  const patient = creation.data;
  const sessionCreation = await patientsActions.createPatientSession({
    discipline: "speech",
    patientId: patient.id,
    type: "therapy",
  });
  assert.ok(sessionCreation.ok);
  const session = sessionCreation.data;
  const testCreation = await patientsActions.createPatientTest({
    evaluatedProcess: "memory",
    patientId: patient.id,
    sessionId: session.id,
  });
  assert.ok(testCreation.ok);
  const result = testCreation.data;

  setRequestCookie(memberCookie);
  assert.equal(await patientsActions.getPatientById(patient.id), undefined);
  const foreignMutations = await Promise.all([
    patientsActions.updatePatient(patient.id, { firstName: "Hijacked" }),
    patientsActions.deletePatient(patient.id),
    patientsActions.createPatientSession({
      discipline: "speech",
      patientId: patient.id,
      type: "therapy",
    }),
    patientsActions.updatePatientSession(session.id, patient.id, {
      observations: "Hijacked",
    }),
    patientsActions.deletePatientSession(session.id, patient.id),
    patientsActions.createPatientTest({
      evaluatedProcess: "memory",
      patientId: patient.id,
    }),
    patientsActions.updatePatientTest(result.id, patient.id, {
      score: "Hijacked",
    }),
    patientsActions.deletePatientTest(result.id, patient.id),
  ]);
  for (const mutation of foreignMutations) {
    assert.equal(mutation.ok, false);
    assert.equal(mutation.error.code, "patient.NOT_FOUND");
  }

  const ownCreation = await patientsActions.createPatient({
    firstName: "Other",
    lastName: "Patient",
  });
  assert.ok(ownCreation.ok);
  const ownPatient = ownCreation.data;
  const wrongParent = await patientsActions.updatePatientSession(
    session.id,
    ownPatient.id,
    {
      observations: "Wrong parent",
    }
  );
  assert.equal(wrongParent.ok, false);
  assert.equal(wrongParent.error.code, "patient.SESSION_NOT_FOUND");
  const wrongSession = await patientsActions.createPatientTest({
    evaluatedProcess: "memory",
    patientId: ownPatient.id,
    sessionId: session.id,
  });
  assert.equal(wrongSession.ok, false);
  assert.equal(wrongSession.error.code, "patient.SESSION_NOT_FOUND");
  assert.equal(
    (
      await database.query.patients.findFirst({
        where: eq(schema.patients.id, patient.id),
      })
    )?.firstName,
    "Private"
  );

  setRequestCookie(ownerCookie);
  await patientsActions.updatePatient(patient.id, { firstName: "Updated" });
  await patientsActions.updatePatientSession(session.id, patient.id, {
    observations: "Updated",
  });
  await patientsActions.updatePatientTest(result.id, patient.id, {
    score: "Updated",
  });
  const updated = await patientsActions.getPatientById(patient.id);
  assert.equal(updated?.firstName, "Updated");
  assert.equal(
    (
      await database.query.patientSessions.findFirst({
        where: eq(schema.patientSessions.id, session.id),
      })
    )?.observations,
    "Updated"
  );
  assert.equal(
    (
      await database.query.patientTests.findFirst({
        where: eq(schema.patientTests.id, result.id),
      })
    )?.score,
    "Updated"
  );
});
