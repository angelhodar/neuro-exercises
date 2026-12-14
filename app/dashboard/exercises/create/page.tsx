import { Brain } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { listRequirementDrafts } from "@/lib/exercises/requirement-drafts";
import { DraftControl, IdeaForm } from "./draft-controls";

const labels = {
  approving: "Creando ejercicio",
  interrupted: "Revisión pendiente",
  question: "Esperando respuesta",
  proposal: "Listo para aprobar",
};

export default async function CreateExercisePage({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string; page?: string }>;
}) {
  const user = await requireAuth();
  const { draft, page: rawPage } = await searchParams;
  // Keep bookmarked drafts from the original single-screen flow working.
  if (draft) {
    if (!z.uuid().safeParse(draft).success) {
      notFound();
    }
    redirect(`/dashboard/exercises/create/${draft}`);
  }
  const page = z.coerce
    .number()
    .int()
    .positive()
    .max(1_000_000)
    .catch(1)
    .parse(rawPage);
  const { items, hasMore } = await listRequirementDrafts(user.id, page);
  if (!items.length && page > 1) {
    redirect("/dashboard/exercises/create");
  }
  return (
    <div className="-m-4 min-h-[calc(100vh-3rem)] w-[calc(100%+2rem)] bg-linear-to-b from-blue-50/70 via-white to-white px-4 py-8 pb-12 sm:px-6 md:py-10 md:pb-16 lg:px-8">
      <main className="mx-auto mt-12 w-full max-w-4xl md:mt-20">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-blue-700 text-white shadow-lg shadow-blue-700/20">
            <Brain className="size-6" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-blue-950 md:text-5xl">
            ¿Qué ejercicio quieres crear?
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-blue-900/65 md:text-lg">
            Describe la idea inicial. Antes de construirla, afinaremos solo los
            detalles que puedan cambiar el resultado.
          </p>
        </div>
        <IdeaForm />
        {items.length > 0 ? (
          <section className="mt-10 space-y-3">
            <h2 className="font-semibold">Mis borradores</h2>
            <ul className="grid gap-3">
              {items.map((item) => (
                <li
                  className="flex items-center rounded-xl border bg-card pr-3 text-sm transition-colors hover:bg-muted"
                  key={item.id}
                >
                  <Link
                    prefetch={false}
                    className="min-w-0 flex-1 p-4"
                    href={`/dashboard/exercises/create/${item.id}`}
                  >
                    <p className="line-clamp-2 font-medium">{item.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {labels[item.status]} · Actualizado{" "}
                      {item.updatedAt.toLocaleDateString("es-ES")}
                    </p>
                  </Link>
                  {item.status === "approving"
                    ? null
                    : (["rename", "delete"] as const).map((operation) => (
                        <DraftControl
                          operation={operation}
                          key={operation}
                          draftId={item.id}
                          revision={item.revision}
                          title={item.title}
                        />
                      ))}
                </li>
              ))}
            </ul>
            <nav
              aria-label="Páginas de borradores"
              className="flex justify-between text-sm text-primary"
            >
              {page > 1 ? (
                <Link href={`?page=${page - 1}`}>Ver anteriores</Link>
              ) : null}
              {hasMore ? (
                <Link className="ml-auto" href={`?page=${page + 1}`}>
                  Ver más borradores
                </Link>
              ) : null}
            </nav>
          </section>
        ) : null}
      </main>
    </div>
  );
}
