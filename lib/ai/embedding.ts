import { embed, embedMany } from "ai";
import { createEvlogIntegration } from "evlog/ai";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";

const EMBEDDING_MODEL = "google/gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;

const queryEmbeddingCache = new Map<string, number[]>();

export async function generateEmbedding(text: string): Promise<number[]> {
  const { embedding } = await embed({
    model: EMBEDDING_MODEL,
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_DOCUMENT",
      },
    },
    value: text,
  });
  return embedding;
}

export async function generateQueryEmbedding(query: string): Promise<number[]> {
  const log = getRequestLogger();
  const cached = queryEmbeddingCache.get(query);

  if (cached) {
    log.set({ embeddingCacheHit: true });
    return cached;
  }

  const { embedding } = await embed({
    model: EMBEDDING_MODEL,
    telemetry: {
      integrations: [createEvlogIntegration(log)],
      recordInputs: false,
      recordOutputs: false,
    },
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    },
    value: query,
  });

  queryEmbeddingCache.set(query, embedding);
  return embedding;
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  const { embeddings } = await embedMany({
    model: EMBEDDING_MODEL,
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_DOCUMENT",
      },
    },
    values: texts,
  });
  return embeddings;
}
