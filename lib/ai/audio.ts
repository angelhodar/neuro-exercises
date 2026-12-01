import { Buffer } from "node:buffer";
import { gateway, generateSpeech } from "ai";
import { config } from "@/lib/config";

export async function generateAudio(text: string): Promise<Buffer> {
  const { audio } = await generateSpeech({
    language: "es",
    model: gateway.speechModel(config.AI_SPEECH_MODEL),
    outputFormat: "mp3",
    text,
    voice: "aai-malena",
  });
  return Buffer.from(audio.uint8Array);
}
