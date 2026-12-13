import assert from "node:assert/strict";

import { test } from "node:test";
import { eq } from "drizzle-orm";

import * as schema from "@/lib/db/schema";

import { setupDatabase } from "@/tests/support/integration/database";

const { database } = setupDatabase({
  migration: "0009_public_sage.sql",
  sql: `
    INSERT INTO users (id, email, name) VALUES ('legacy-user', 'legacy@example.invalid', NULL), ('later-user', 'later@example.invalid', 'Later');
    INSERT INTO organizations (id, name, slug) VALUES ('legacy-org', 'Legacy', NULL), ('owned-org', 'Owned', 'owned-org');
    INSERT INTO members (id, organization_id, user_id, role, created_at) VALUES
      ('legacy-admin', 'legacy-org', 'legacy-user', 'admin', '2020-01-01'),
      ('later-admin', 'legacy-org', 'later-user', 'admin', '2020-01-02'),
      ('preserved-admin', 'owned-org', 'later-user', 'admin', '2020-01-01'),
      ('existing-owner', 'owned-org', 'legacy-user', 'owner', '2020-01-02');
  `,
});

test("auth migration backfills required fields and preserves/promotes organization owners", async () => {
  const legacyUser = await database.query.users.findFirst({
    where: eq(schema.users.id, "legacy-user"),
  });
  const legacyOrganization = await database.query.organization.findFirst({
    where: eq(schema.organization.id, "legacy-org"),
  });
  const legacyAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "legacy-admin"),
  });
  const existingOwner = await database.query.member.findFirst({
    where: eq(schema.member.id, "existing-owner"),
  });
  assert.equal(legacyUser?.name, "legacy@example.invalid");
  assert.equal(legacyOrganization?.slug, "legacy-legacy-org");
  assert.equal(legacyAdmin?.role, "owner");
  assert.equal(existingOwner?.role, "owner");
  const laterAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "later-admin"),
  });
  const preservedAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "preserved-admin"),
  });
  assert.equal(laterAdmin?.role, "admin");
  assert.equal(preservedAdmin?.role, "admin");
});
