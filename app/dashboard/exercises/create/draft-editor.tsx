"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import { getErrorMessage } from "@/lib/errors/messages";
import {
  useExerciseCreationActions,
  useExerciseCreationState,
} from "./exercise-creation-context";
import { RefinementConversation } from "./refinement-conversation";
import {
  ExerciseCreationControls,
  RequirementsDocument,
} from "./requirements-document";

export function DraftEditor() {
  const { type, displayBrief } = useExerciseCreationState();
  const { retryRefinement } = useExerciseCreationActions();
  const isMobile = useIsMobile();
  return (
    <main className="-m-4 flex h-[calc(100vh-3rem)] w-[calc(100%+2rem)] flex-col bg-card">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b px-5 py-2 text-xs text-muted-foreground">
        <span>El borrador se guarda al enviar cada respuesta.</span>
        <Link
          prefetch={false}
          className="text-primary hover:underline"
          href="/dashboard/exercises/create"
        >
          Mis borradores
        </Link>
      </div>
      {type === "missing" ? (
        <p className="border-b px-5 py-2 text-sm" role="alert">
          {getErrorMessage("exercise.DRAFT_NOT_FOUND")}
        </p>
      ) : null}
      {type === "conflict" ? (
        <div
          className="flex items-center justify-between gap-4 border-b px-5 py-2 text-sm"
          role="alert"
        >
          <span>{getErrorMessage("exercise.DRAFT_CONFLICT")}</span>
          <Button
            onClick={() => window.location.reload()}
            size="sm"
            variant="outline"
          >
            Recargar borrador
          </Button>
        </div>
      ) : null}
      {type === "interrupted" ? (
        <div className="flex items-center justify-between gap-4 border-b px-5 py-2 text-sm">
          <span>
            La revisión quedó pendiente. Puedes continuar el borrador.
          </span>
          <Button onClick={retryRefinement} size="sm" variant="outline">
            Continuar borrador
          </Button>
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        {displayBrief ? (
          <ResizablePanelGroup
            className="overflow-hidden"
            orientation={isMobile ? "vertical" : "horizontal"}
          >
            <ResizablePanel defaultSize={45} minSize={30}>
              <RefinementConversation />
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={55} minSize={30}>
              <RequirementsDocument brief={displayBrief.input.brief}>
                <ExerciseCreationControls />
              </RequirementsDocument>
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <div className="mx-auto h-full w-full max-w-3xl">
            <RefinementConversation />
          </div>
        )}
      </div>
    </main>
  );
}
