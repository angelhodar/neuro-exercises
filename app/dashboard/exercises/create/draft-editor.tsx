"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, CornerDownLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import type { AskUserQuestionInput } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import {
  exerciseRevisionSchema,
  MAX_BRIEF_FEEDBACK_LENGTH,
} from "@/lib/schemas/exercise-refinement";
import type { DraftVersion } from "@/lib/schemas/exercise-refinement";
import { DraftProgress } from "./draft-progress";
import { QuestionCard } from "./refinement-question";
import { useRequirementDraft } from "./use-requirement-draft";

type Step =
  | { type: "question"; input: AskUserQuestionInput; toolCallId: string }
  | { type: "proposal" | "interrupted" };

function RevisionForm({ onRevise }: { onRevise: (feedback: string) => void }) {
  const form = useForm({
    resolver: zodResolver(exerciseRevisionSchema),
    defaultValues: { feedback: "" },
  });
  return (
    <form
      className="space-y-2"
      onSubmit={form.handleSubmit(({ feedback }) => onRevise(feedback))}
    >
      <InputGroup className="rounded-xl">
        <InputGroupTextarea
          {...form.register("feedback")}
          className="max-h-48 min-h-14 px-3 pt-3"
          aria-label="Cambios en los requisitos"
          placeholder="Describe qué quieres cambiar en los requisitos..."
          maxLength={MAX_BRIEF_FEEDBACK_LENGTH}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <InputGroupAddon align="block-end" className="justify-end pt-0">
          <InputGroupButton
            aria-label="Solicitar cambios"
            title="Solicitar cambios"
            type="submit"
            size="icon-sm"
            variant="default"
            className="rounded-full"
          >
            <CornerDownLeft aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <p className="text-sm text-destructive empty:hidden" role="alert">
        {form.formState.errors.feedback?.message}
      </p>
    </form>
  );
}

export function DraftEditor({
  version,
  title,
  step,
  brief,
  children,
}: {
  version: DraftVersion;
  title: string;
  step: Step;
  brief: ReactNode;
  children: ReactNode;
}) {
  const { submit, pending, notice } = useRequirementDraft(version);
  const isMobile = useIsMobile();
  const conversation = (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      <fieldset
        key={version.revision}
        className="max-h-[70%] min-w-0 overflow-y-auto border-t p-4 disabled:opacity-65"
        disabled={pending !== null}
      >
        {step.type === "question" ? (
          <QuestionCard
            input={step.input}
            onAnswer={(answer) =>
              submit({ type: "answer", answer, toolCallId: step.toolCallId })
            }
          />
        ) : null}
        {step.type === "interrupted" ? (
          <div className="space-y-3 text-sm">
            <p>
              La revisión está pendiente. Puedes continuar desde el último
              cambio guardado.
            </p>
            <Button onClick={() => submit({ type: "continue" })}>
              {version.revision === 0 ? "Continuar borrador" : "Reintentar"}
            </Button>
          </div>
        ) : null}
        {step.type === "proposal" ? (
          <RevisionForm
            onRevise={(feedback) => submit({ type: "revise", feedback })}
          />
        ) : null}
      </fieldset>
      {pending && pending !== "approve" ? (
        <div className="px-4 pb-4">
          <DraftProgress action={pending} />
        </div>
      ) : null}
    </div>
  );
  return (
    <main className="-m-4 flex h-[calc(100dvh-3rem)] w-[calc(100%+2rem)] flex-col bg-card">
      <header className="flex items-center gap-4 border-b px-5 py-3 text-sm">
        <h1 className="min-w-0 flex-1 truncate font-medium">{title}</h1>
        {pending ? null : (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Check className="size-4" />
            Historial guardado
          </span>
        )}
        <Link
          prefetch={false}
          href="/dashboard/exercises/create"
          className="text-primary hover:underline"
        >
          Mis borradores
        </Link>
      </header>
      {notice ? (
        <p role="alert" className="border-b bg-muted px-5 py-3 text-sm">
          {notice}
        </p>
      ) : null}
      <div className="min-h-0 flex-1">
        {brief ? (
          <ResizablePanelGroup
            orientation={isMobile ? "vertical" : "horizontal"}
          >
            <ResizablePanel defaultSize={45} minSize={30}>
              {conversation}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={55} minSize={30}>
              <section className="flex h-full min-h-0 flex-col bg-card">
                {brief}
                <footer className="flex items-center justify-end gap-3 border-t p-4">
                  {step.type === "proposal" ? null : (
                    <p className="text-sm text-muted-foreground">
                      Propuesta anterior. Completa la revisión para aprobar.
                    </p>
                  )}
                  {pending === "approve" ? (
                    <DraftProgress action="approve" />
                  ) : (
                    <Button
                      disabled={pending !== null || step.type !== "proposal"}
                      onClick={() => submit({ type: "approve" })}
                    >
                      <Sparkles />
                      Crear ejercicio
                    </Button>
                  )}
                </footer>
              </section>
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <div className="mx-auto h-full max-w-3xl">{conversation}</div>
        )}
      </div>
    </main>
  );
}
