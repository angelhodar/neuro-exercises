import { getMediasByTags } from "@/app/actions/media";
import { VisualRecognitionExerciseClient } from "@/app/exercises/visual-recognition/visual-recognition-exercise.client";
import type {
  ImageData,
  VisualRecognitionConfig,
} from "@/app/exercises/visual-recognition/visual-recognition.schema";

interface VisualRecognitionExerciseProps {
  config: VisualRecognitionConfig;
}

async function getImagesForExercise(tags: string[]): Promise<ImageData[]> {
  const medias = await getMediasByTags(tags);

  return medias.map((media) => ({
    id: media.id.toString(),
    name: media.name,
    tags: media.tags ?? [],
    url: media.blobKey,
  }));
}

export async function Exercise({ config }: VisualRecognitionExerciseProps) {
  const images = await getImagesForExercise(config.tags);
  return <VisualRecognitionExerciseClient config={config} images={images} />;
}
