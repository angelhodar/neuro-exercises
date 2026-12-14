import { hashPassword } from "better-auth/crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { db } from "@/lib/db";
import { medias, users } from "@/lib/db/schema";
import { e2eIdentities } from "@/lib/e2e/fixtures";
import type { E2ESetupOptions } from "@/lib/e2e/fixtures";

// Two pending questions let the browser save the first answer without inference.
const idea = "Practicar atención visual";
const draftMessages: ExerciseRefinementMessage[] = [
  { id: "idea", role: "user", parts: [{ type: "text", text: idea }] },
  {
    id: "questions",
    role: "assistant",
    parts: [
      { type: "step-start" },
      {
        type: "tool-askUserQuestion",
        toolCallId: "trials",
        state: "input-available",
        input: { question: "¿Cuántos intentos?" },
      },
      {
        type: "tool-askUserQuestion",
        toolCallId: "time",
        state: "input-available",
        input: { question: "¿Con límite de tiempo?" },
      },
    ],
  },
];

// Never upload assets or accept names, URLs, tags or IDs from the caller.
function fixtureImages(runId: string) {
  return [
    { file: "cat", name: "Gato sintético", category: "animal" },
    { file: "dog", name: "Perro sintético", category: "animal" },
    { file: "bread", name: "Pan sintético", category: "comida" },
  ].map(({ file, name, category }) => ({
    blobKey: `https://media.example.invalid/${runId}/${file}.png`,
    name,
    tags: [`e2e-${category}-${runId}`],
  }));
}

async function setupImages(runId: string, authorId: string) {
  const images = fixtureImages(runId);
  return await db.transaction(async (tx) => {
    // Serialize retries for this account without locking other test runs.
    const [owner] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, authorId), eq(users.role, "user")))
      .for("update");
    if (!owner) {
      throw new Error("Missing synthetic media owner");
    }
    const { id, blobKey, name, tags, mimeType, metadata, thumbnailKey } =
      medias;
    const columns = {
      id,
      blobKey,
      name,
      tags,
      mimeType,
      metadata,
      thumbnailKey,
    };
    const existing = await tx
      .select(columns)
      .from(medias)
      .where(
        and(
          eq(medias.authorId, authorId),
          inArray(
            blobKey,
            images.map((image) => image.blobKey)
          )
        )
      );
    if (existing.length) {
      if (existing.length !== images.length) {
        throw new Error("Incomplete synthetic media set");
      }
      return existing;
    }
    return await tx
      .insert(medias)
      .values(images.map((image) => ({ ...image, authorId })))
      .returning(columns);
  });
}

export async function setupE2ERun(
  runId: string,
  namespace: string,
  token: string,
  { withMedia, withDraft }: E2ESetupOptions
) {
  const identities = e2eIdentities(runId, namespace, token);
  const { professional, stranger } = identities;
  const [professionalHash, strangerHash] = await Promise.all([
    hashPassword(professional.password),
    hashPassword(stranger.password),
  ]);
  // Create both accounts atomically without overwriting existing credentials.
  await db.execute(sql`
    WITH inserted AS (
      INSERT INTO users (id, email, name, role) VALUES
        (${professional.id}, ${professional.email}, ${professional.name}, 'user'),
        (${stranger.id}, ${stranger.email}, ${stranger.name}, 'user')
      ON CONFLICT (id) DO NOTHING RETURNING id
    ), seeded_draft AS (
      INSERT INTO exercise_requirement_drafts (id, creator_id, title, messages, status)
      SELECT gen_random_uuid()::text, id, ${idea}, ${JSON.stringify(draftMessages)}::jsonb, 'question'
      FROM inserted WHERE id = ${professional.id} AND ${withDraft ?? false}
    )
    INSERT INTO accounts (id, account_id, provider_id, user_id, password)
      SELECT id, id, 'credential', id,
        CASE WHEN id = ${professional.id} THEN ${professionalHash} ELSE ${strangerHash} END
      FROM inserted
  `);
  const stored = await db
    .select()
    .from(users)
    .where(inArray(users.id, [professional.id, stranger.id]));
  if (
    stored.length !== 2 ||
    stored.some((user) => {
      const expected = user.id === professional.id ? professional : stranger;
      return (
        user.email !== expected.email ||
        user.name !== expected.name ||
        user.role !== "user"
      );
    })
  ) {
    throw new Error(
      "Synthetic account identity changed; refusing to overwrite it"
    );
  }
  const media = withMedia
    ? await setupImages(runId, professional.id)
    : undefined;
  return { ...identities, runId, media };
}

export async function cleanupE2ERun(
  runId: string,
  namespace: string,
  token: string
) {
  const { professional, stranger } = e2eIdentities(runId, namespace, token);
  const imageKeys = fixtureImages(runId).map((image) => image.blobKey);
  // Never accept arbitrary IDs, email prefixes, or table names from a caller.
  // Remove owned exercises and organizations before users (their creator
  // foreign keys are SET NULL). Dependent rows follow their normal cascades.
  await db.execute(sql`
    WITH owned AS MATERIALIZED (
      SELECT id FROM users WHERE role = 'user' AND (
        (id = ${professional.id} AND email = ${professional.email} AND name = ${professional.name}) OR
        (id = ${stranger.id} AND email = ${stranger.email} AND name = ${stranger.name})
      ) FOR UPDATE
    ), removed_media AS (
      DELETE FROM medias WHERE creator_id = ${professional.id}
        AND creator_id IN (SELECT id FROM owned)
        AND blob_key IN ${imageKeys} RETURNING id
    ), removed_exercises AS (
      DELETE FROM exercises WHERE creator_id IN (SELECT id FROM owned) RETURNING id
    ), removed_organizations AS (
      DELETE FROM organizations WHERE creator_id IN (SELECT id FROM owned) RETURNING id
    )
    DELETE FROM users WHERE id IN (SELECT id FROM owned)
      AND (SELECT count(*) FROM removed_media) >= 0
      AND (SELECT count(*) FROM removed_exercises) >= 0
      AND (SELECT count(*) FROM removed_organizations) >= 0
  `);
}
