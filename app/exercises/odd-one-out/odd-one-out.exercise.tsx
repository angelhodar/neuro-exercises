import { inArray } from "drizzle-orm";
import type { OddOneOutConfig } from "@/app/exercises/odd-one-out/odd-one-out.schema";
import { db } from "@/lib/db";
import { medias } from "@/lib/db/schema";
import { OddOneOutExerciseClient } from "./odd-one-out-exercise.client";

interface OddOneOutExerciseProps {
  config: OddOneOutConfig;
}

export async function Exercise({ config }: OddOneOutExerciseProps) {
  const allMediaIds = [
    ...new Set(
      config.questions.flatMap((q) => [
        ...q.patternMedias.map((m) => m.id),
        ...q.outlierMedia.map((m) => m.id),
      ])
    ),
  ];

  const allMediasFromDb = await db.query.medias.findMany({
    columns: {
      blobKey: true,
      id: true,
      name: true,
    },
    where: inArray(medias.id, allMediaIds),
  });

  return <OddOneOutExerciseClient config={config} medias={allMediasFromDb} />;
}
