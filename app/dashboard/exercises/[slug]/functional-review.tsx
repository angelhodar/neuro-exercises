"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck } from "lucide-react";
import Image from "next/image";
import { parseAsInteger, useQueryState } from "nuqs";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { reviewRunViewSchema } from "@/lib/ai/agents/reviewer/report";
import type { ReviewRunView } from "@/lib/ai/agents/reviewer/report";
import { getErrorMessage, readResponseErrorCode } from "@/lib/errors/messages";

const areas = {
  activity: "Actividad",
  completion: "Finalización",
  configuration: "Configuración",
  results: "Resultados",
  visual: "Presentación visual",
};

const verdicts = {
  fail: "No coincide",
  pass: "Coincide",
  unverified: "Sin verificar",
};

const dateFormat = new Intl.DateTimeFormat("es", {
  dateStyle: "medium",
  timeStyle: "short",
});

function ReviewReport({
  run,
  endpoint,
}: {
  run: ReviewRunView;
  endpoint: string;
}) {
  if (run.status === "running") {
    return <output>Revisión en curso. Puede tardar unos minutos.</output>;
  }
  if (!run.report) {
    return (
      <output>
        La revisión no pudo completarse. Puedes iniciar una nueva.
      </output>
    );
  }
  return (
    <div className="space-y-4">
      {run.finishedAt && (
        <p className="text-muted-foreground">
          Finalizada el {dateFormat.format(new Date(run.finishedAt))}
        </p>
      )}
      <p>{run.report.summary}</p>
      <ul className="space-y-3">
        {run.report.checks.map((check, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- The saved report is immutable and may contain duplicate titles.
          <li className="space-y-2 rounded-lg border p-3" key={index}>
            <h3 className="font-semibold">{check.title}</h3>
            <p className="text-muted-foreground">
              {areas[check.area]} · {verdicts[check.status]}
            </p>
            <p>
              <strong>Esperado:</strong> {check.expected}
            </p>
            <p>
              <strong>Observado:</strong> {check.observed}
            </p>
            <details>
              <summary className="cursor-pointer font-medium">
                Pasos y evidencias
              </summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                {check.steps.map((step, stepIndex) => (
                  // oxlint-disable-next-line react/no-array-index-key -- Ordered steps are immutable.
                  <li key={stepIndex}>{step}</li>
                ))}
              </ol>
              {check.evidence?.map(({ artifactId, caption }) => (
                <figure
                  className="mt-3 space-y-1"
                  key={`${artifactId}-${caption}`}
                >
                  <Image
                    alt={caption}
                    className="h-auto w-full rounded-md border"
                    height={720}
                    src={`${endpoint}/${run.id}/${artifactId}`}
                    unoptimized
                    width={1280}
                  />
                  <figcaption>{caption}</figcaption>
                </figure>
              ))}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewDialog({
  checkpointId,
  configured,
  version,
}: {
  checkpointId: number;
  configured: boolean;
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const endpoint = `/api/functional-reviews/${checkpointId}`;
  const queryClient = useQueryClient();
  const queryKey = ["functional-review", checkpointId];
  const review = useQuery({
    enabled: open,
    queryFn: async ({ signal }) => {
      const response = await fetch(endpoint, { signal });
      if (!response.ok) {
        throw new Error(
          readResponseErrorCode(await response.text()) ?? "review.FAILED"
        );
      }
      return reviewRunViewSchema.nullable().parse(await response.json());
    },
    queryKey,
    refetchInterval: (query) =>
      open && query.state.data?.status === "running" ? 3000 : false,
  });
  const start = useMutation({
    mutationFn: async () => {
      const response = await fetch(endpoint, {
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (response.status === 409) {
        await queryClient.invalidateQueries({ queryKey });
        return null;
      }
      if (!response.ok) {
        throw new Error(
          readResponseErrorCode(await response.text()) ?? "review.FAILED"
        );
      }
      return reviewRunViewSchema.parse(await response.json());
    },
    onSuccess: async (run) => {
      if (run) {
        await queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData(queryKey, run);
      }
    },
  });

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <ClipboardCheck />
        Revisión funcional
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Revisión funcional · v{version}</DialogTitle>
          <DialogDescription>
            Comprueba esta versión con la especificación acordada. El informe es
            orientativo y no evalúa la idoneidad clínica ni autoriza la
            publicación.
          </DialogDescription>
        </DialogHeader>
        {review.isPending && <output>Cargando revisión…</output>}
        {review.error && (
          <p role="alert">
            {getErrorMessage(review.error.message, "review.FAILED")}
          </p>
        )}
        {review.data && <ReviewReport endpoint={endpoint} run={review.data} />}
        {!configured && <p>La revisión funcional no está configurada.</p>}
        {start.error && (
          <p role="alert">
            {getErrorMessage(start.error.message, "review.FAILED")}
          </p>
        )}
        <div>
          <Button
            disabled={
              !configured ||
              review.isPending ||
              start.isPending ||
              review.data?.status === "running"
            }
            onClick={() => start.mutate()}
          >
            Ejecutar revisión funcional
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function FunctionalReview({
  checkpoints,
  configured,
}: {
  checkpoints: { id: number; version: number }[];
  configured: boolean;
}) {
  const [gen] = useQueryState("gen", parseAsInteger);
  const checkpoint =
    gen === null
      ? checkpoints.at(-1)
      : checkpoints.find(({ id }) => id === gen);
  if (!checkpoint) {
    return null;
  }
  return (
    <div className="flex justify-end px-2 pt-2">
      <ReviewDialog
        checkpointId={checkpoint.id}
        configured={configured}
        key={checkpoint.id}
        version={checkpoint.version}
      />
    </div>
  );
}
