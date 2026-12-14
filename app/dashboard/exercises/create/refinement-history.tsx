import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { QuestionAnswer } from "./refinement-question";

type Part = ExerciseRefinementMessage["parts"][number];

function HistoryEntry({ part }: { part: Part }) {
  if (part.type === "reasoning" && part.text.trim()) {
    return (
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">Razonamiento</summary>
        <p className="mt-2 whitespace-pre-wrap">{part.text}</p>
      </details>
    );
  }
  if (part.type === "text" && part.text.trim()) {
    return <p className="whitespace-pre-wrap">{part.text}</p>;
  }
  if (
    part.type === "tool-askUserQuestion" &&
    part.state === "output-available"
  ) {
    return (
      <dl className="space-y-2">
        <dt className="font-medium">{part.input.question}</dt>
        <dd>
          <QuestionAnswer answer={part.output} />
        </dd>
      </dl>
    );
  }
  if (
    part.type === "tool-proposeExerciseBrief" &&
    part.state === "output-available" &&
    part.output.feedback
  ) {
    return (
      <dl className="space-y-1">
        <dt className="font-medium">Cambios solicitados</dt>
        <dd className="whitespace-pre-wrap">{part.output.feedback}</dd>
      </dl>
    );
  }
  return null;
}

export function RefinementHistory({
  messages,
}: {
  messages: ExerciseRefinementMessage[];
}) {
  return (
    <section
      aria-label="Historial de requisitos"
      className="space-y-4 text-sm wrap-anywhere"
    >
      {messages.map((message) => (
        <div
          key={message.id}
          className="space-y-3 border-l-2 pl-4 empty:hidden"
        >
          {message.role === "user" ? (
            <h2 className="font-medium text-primary">Idea inicial</h2>
          ) : null}
          {message.parts.map((part, index) => (
            <HistoryEntry key={`${message.id}-${index}`} part={part} />
          ))}
        </div>
      ))}
    </section>
  );
}
