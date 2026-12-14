import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { formatExerciseBrief } from "@/lib/ai/agents/common/exercise-brief";
import type { ExerciseBrief } from "@/lib/schemas/exercise-refinement";

export function RequirementsDocument({ brief }: { brief: ExerciseBrief }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="prose prose-sm max-w-none prose-headings:mt-6 prose-headings:mb-2 prose-h1:mt-0 prose-li:my-1">
        <Markdown remarkPlugins={[remarkGfm]}>
          {formatExerciseBrief(brief)}
        </Markdown>
      </div>
    </div>
  );
}
