"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";

const labels = {
  idea: "Revisando tu idea",
  answer: "Revisando tu respuesta",
  revise: "Revisando los cambios solicitados",
  continue: "Retomando la revisión",
  approve: "Preparando el ejercicio",
};

export function DraftProgress({ action }: { action: keyof typeof labels }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, []);

  let detail = "La siguiente pregunta o propuesta aparecerá aquí.";
  if (slow) {
    detail = "Seguimos trabajando. No hace falta volver a enviar la solicitud.";
  } else if (action === "idea") {
    detail = "Tu idea ya está guardada en Mis borradores.";
  } else if (action === "approve") {
    detail = "Cuando esté listo, se abrirá el editor.";
  }

  return (
    <output
      className="flex items-center gap-3 rounded-xl border border-primary/15 bg-primary/5 p-3 text-sm"
      aria-live="polite"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Sparkles aria-hidden="true" className="size-5" />
      </span>
      <span className="flex-1">
        <span className="block font-medium">{labels[action]}…</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <Spinner
        aria-hidden="true"
        className="mr-1 size-5 text-primary motion-reduce:animate-none"
      />
    </output>
  );
}
