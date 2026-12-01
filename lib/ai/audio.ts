import { Buffer } from "node:buffer";
import { gateway, generateSpeech } from "ai";

export async function generateAudio(text: string): Promise<Buffer> {
  const { audio } = await generateSpeech({
    language: "es",
    model: gateway.speechModel("assemblyai/tts-1"),
    outputFormat: "mp3",
    text,
    voice: "aai-malena",
  });
  return Buffer.from(audio.uint8Array);
}
