import { Buffer } from "node:buffer";
import { generateSpeech } from "ai";

export async function generateAudio(text: string): Promise<Buffer> {
  const { audio } = await generateSpeech({
    instructions: "Lee el texto en español de España, con dicción clara.",
    model: "google/gemini-3.8-flash-lite-tts",
    outputFormat: "wav",
    text,
  });
  return Buffer.from(audio.uint8Array);
}
