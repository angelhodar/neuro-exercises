"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Sparkles, Trash2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  createRequirementDraft,
  deleteRequirementDraft,
  refineRequirementDraft,
  renameRequirementDraft,
} from "@/app/actions/exercises";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/errors/messages";
import type { DraftVersion } from "@/lib/schemas/exercise-refinement";
import { exerciseIdeaSchema } from "@/lib/schemas/exercises";
import type { ExerciseIdeaSchema } from "@/lib/schemas/exercises";
import { DraftProgress } from "./draft-progress";

export function IdeaForm() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const form = useForm<ExerciseIdeaSchema>({
    defaultValues: { prompt: "" },
    resolver: zodResolver(exerciseIdeaSchema),
  });
  async function start({ prompt }: ExerciseIdeaSchema) {
    setError(undefined);
    try {
      const result = await createRequirementDraft(prompt);
      if (!result.ok) {
        setError(getErrorMessage(result.error.code));
        return;
      }
      const { id } = result.data;
      setSaved(true);
      try {
        await refineRequirementDraft({
          draftId: id,
          revision: 0,
          action: { type: "continue" },
        });
      } catch {
        // Even a lost response can be recovered by opening the saved draft.
      }
      router.push(`/dashboard/exercises/create/${id}`);
    } catch {
      setError("No se pudo guardar el borrador. Inténtalo de nuevo.");
    }
  }
  return (
    <Form {...form}>
      <form className="space-y-4" onSubmit={form.handleSubmit(start)}>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <FormField
          control={form.control}
          name="prompt"
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <Textarea
                  {...field}
                  readOnly={form.formState.isSubmitting || saved}
                  aria-label="Idea del ejercicio"
                  className="min-h-52 resize-none rounded-2xl border-blue-200 bg-white p-5 text-base shadow-xl shadow-blue-900/5 md:text-lg"
                  placeholder="Por ejemplo: un ejercicio de atención sostenida en el que aparezcan animales y el paciente responda solo cuando vea un gato..."
                  rows={8}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {saved ? (
          <DraftProgress action="idea" />
        ) : (
          <Button
            className="ml-auto flex"
            disabled={form.formState.isSubmitting}
            type="submit"
          >
            {form.formState.isSubmitting ? (
              <Loader2 className="motion-safe:animate-spin" />
            ) : (
              <Sparkles />
            )}
            {form.formState.isSubmitting ? "Guardando idea…" : "Afinar idea"}
          </Button>
        )}
      </form>
    </Form>
  );
}

export function DraftControl({
  title,
  operation,
  ...version
}: DraftVersion & { title: string; operation: "rename" | "delete" }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const rename = operation === "rename";
  async function submit(data: FormData) {
    const newTitle = data.get("title");
    setPending(true);
    try {
      const result = rename
        ? await renameRequirementDraft({
            ...version,
            title: typeof newTitle === "string" ? newTitle : "",
          })
        : await deleteRequirementDraft(version);
      if (result.ok) {
        setOpen(false);
      } else {
        if (result.error.code === "exercise.DRAFT_CONFLICT") {
          router.refresh();
        }
        setError(getErrorMessage(result.error.code));
      }
    } catch {
      setError(
        getErrorMessage(
          rename ? "exercise.UPDATE_FAILED" : "exercise.DRAFT_DELETE_FAILED"
        )
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(undefined);
      }}
    >
      <AlertDialogTrigger
        aria-label={`${rename ? "Renombrar" : "Eliminar"} borrador: ${title}`}
        render={<Button size="icon" variant="ghost" />}
      >
        {rename ? <Pencil /> : <Trash2 />}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form action={submit} className="space-y-4">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {rename ? "Renombrar borrador" : "¿Eliminar este borrador?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {rename
                ? "Elige un título para reconocer este borrador."
                : `Se eliminará «${title}» y toda su conversación. Esta acción no se puede deshacer.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {rename ? (
            <Input
              aria-label="Título del borrador"
              name="title"
              defaultValue={title}
              required
              maxLength={100}
              pattern=".*\S.*"
            />
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              type="submit"
              variant={rename ? "default" : "destructive"}
            >
              {rename ? "Guardar" : "Eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
