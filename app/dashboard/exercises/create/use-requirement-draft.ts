"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import {
  approveRequirementDraft,
  refineRequirementDraft,
} from "@/app/actions/exercises";
import { getErrorMessage } from "@/lib/errors/messages";
import type {
  DraftVersion,
  RefinementAction,
} from "@/lib/schemas/exercise-refinement";

type DraftAction = RefinementAction | { type: "approve" };

// The server renders the saved draft after every turn, including partial
// success (the answer was saved but the model did not return a usable step).
export function useRequirementDraft(version: DraftVersion) {
  const router = useRouter();
  const [pending, setPending] = useOptimistic<DraftAction["type"] | null>(null);
  const [notice, setNotice] = useState<string>();
  function submit(action: DraftAction) {
    if (pending) {
      return;
    }
    setNotice(undefined);
    startTransition(async () => {
      setPending(action.type);
      try {
        const result =
          action.type === "approve"
            ? await approveRequirementDraft(version)
            : await refineRequirementDraft({ ...version, action });
        if (result.ok) {
          if ("data" in result) {
            router.replace(`/dashboard/exercises/${result.data.slug}`);
          }
          return;
        }
        setNotice(getErrorMessage(result.error.code));
        if (
          result.error.code === "exercise.DRAFT_CONFLICT" ||
          result.error.code === "exercise.DRAFT_NOT_FOUND"
        ) {
          router.refresh();
        }
      } catch {
        setNotice(
          "No se pudo confirmar el cambio. Comprueba la última versión guardada."
        );
        router.refresh();
      }
    });
  }
  return { pending, notice, submit };
}
