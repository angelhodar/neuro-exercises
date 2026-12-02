import { notFound } from "next/navigation";
import { getExerciseBySlug } from "@/app/actions/exercises";
import { getExerciseGenerations } from "@/app/actions/generations";
import { Chat } from "@/app/dashboard/exercises/[slug]/chat";
import { ExerciseHeader } from "@/app/dashboard/exercises/[slug]/exercise-header";
import { FunctionalReview } from "@/app/dashboard/exercises/[slug]/functional-review";
import { PreviewIframe } from "@/app/dashboard/exercises/[slug]/preview-iframe";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { SandboxProvider } from "@/hooks/use-sandbox";
import { hasReviewBlobConfiguration } from "@/lib/ai/agents/reviewer/evidence";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { config } from "@/lib/config";

interface PageProps {
  params: Promise<{ slug: string }>;
}

interface ChatMessage {
  content: string;
  createdAt: Date;
  id: string;
  role: "user" | "assistant";
}

export default async function ExerciseChatPage({ params }: PageProps) {
  const { slug } = await params;

  const [exercise, user] = await Promise.all([
    getExerciseBySlug(slug),
    requireAuth(),
  ]);

  if (!exercise) {
    return notFound();
  }

  if (!canEditExercise(exercise, user)) {
    return notFound();
  }

  const generations = await getExerciseGenerations(exercise.id);
  const checkpoints = generations
    .filter((generation) => generation.status === "COMPLETED")
    .map((generation, index) => ({
      id: generation.id,
      saved: Boolean(generation.codeBlobKey),
      version: index + 1,
    }))
    .filter((checkpoint) => checkpoint.saved)
    .map(({ id, version }) => ({ id, version }));

  const messages = generations.flatMap((generation) => {
    const m: ChatMessage[] = [
      {
        content: generation.prompt,
        createdAt: generation.createdAt,
        id: `${generation.id}-user`,
        role: "user",
      },
    ];

    if (generation.summary) {
      m.push({
        content: generation.summary,
        createdAt: generation.createdAt,
        id: `${generation.id}-assistant`,
        role: "assistant",
      });
    }

    return m;
  });

  const autoStart =
    generations.length === 1 && generations[0].status === "PENDING";

  return (
    <SandboxProvider
      exerciseId={exercise.id}
      hasCompletedGeneration={generations.some((g) => g.status === "COMPLETED")}
    >
      <div className="h-full bg-linear-to-br from-gray-50 to-gray-100">
        <ResizablePanelGroup className="h-full" orientation="horizontal">
          <ResizablePanel defaultSize="20%" maxSize="50%" minSize="20%">
            <div className="flex h-full flex-col bg-white/80 backdrop-blur-sm">
              <div className="shrink-0">
                <ExerciseHeader exercise={exercise} generations={generations} />
              </div>
              <div className="min-h-0 flex-1">
                <Chat
                  autoStart={autoStart}
                  exercise={exercise}
                  messages={messages}
                />
              </div>
            </div>
          </ResizablePanel>

          <ResizableHandle className="w-px bg-transparent" withHandle />

          <ResizablePanel defaultSize="80%" minSize="50%">
            <div className="relative flex h-full min-h-0 flex-col bg-white/80 backdrop-blur-sm">
              <FunctionalReview
                checkpoints={checkpoints}
                configured={Boolean(
                  config.AGENT_BROWSER_SNAPSHOT_ID &&
                  hasReviewBlobConfiguration()
                )}
              />
              <div className="relative flex min-h-0 flex-1 flex-col">
                <PreviewIframe slug={exercise.slug} />
              </div>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </SandboxProvider>
  );
}
