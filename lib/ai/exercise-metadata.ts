import { generateImage, generateText, Output } from "ai";
import { createAILogger } from "evlog/ai";
import { generateAudio } from "@/lib/ai/audio";
import { config } from "@/lib/config";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { generatedExerciseSchema } from "@/lib/schemas/exercises";
import { uploadBlobPathname } from "@/lib/storage/server";

export async function generateExerciseData(prompt: string) {
  const ai = createAILogger(getRequestLogger());
  const { output } = await generateText({
    instructions:
      "Eres un especialista en neuropsicología y diseño de ejercicios cognitivos. Tu tarea es generar metadatos completos para un ejercicio neurocognitivo basándote en la descripción del usuario. Cada campo del objeto que generes debe seguir exactamente las especificaciones descritas",
    model: ai.wrap(config.AI_METADATA_MODEL),
    output: Output.object({ schema: generatedExerciseSchema }),
    prompt,
    telemetry: { recordInputs: false, recordOutputs: false },
  });
  if (!output) {
    throw new Error("Failed to generate exercise data");
  }
  return output;
}

export async function generateThumbnail(
  thumbnailPrompt: string,
  slug: string
): Promise<string | null> {
  try {
    const { images } = await generateImage({
      model: config.AI_IMAGE_MODEL,
      prompt: `Generate an image of ${thumbnailPrompt.toLowerCase()}, clear and simple, centered, white background`,
      size: "512x512",
    });
    const [image] = images;
    if (!image) {
      throw new Error("Error generating thumbnail");
    }
    return await uploadBlobPathname(
      `thumbnails/${slug}.png`,
      Buffer.from(image.uint8Array)
    );
  } catch {
    getRequestLogger().set({ assets: { thumbnailFailed: true } });
    return null;
  }
}

export async function generateAudioInstructions(
  audioPrompt: string,
  slug: string
): Promise<string | null> {
  try {
    const audioBuffer = await generateAudio(audioPrompt);
    return await uploadBlobPathname(`audio/${slug}.mp3`, audioBuffer);
  } catch {
    getRequestLogger().set({ assets: { audioFailed: true } });
    return null;
  }
}
