ALTER TABLE "exercise_requirement_drafts" ADD COLUMN "status" text DEFAULT 'interrupted' NOT NULL;
--> statement-breakpoint
-- Older assistant messages can contain several steps. A pending question
-- takes precedence; only the last step can offer a proposal for approval.
UPDATE exercise_requirement_drafts
SET status = CASE
  WHEN messages @? '$[*] ? (@.role == "assistant").parts[*] ? (@.type == "tool-askUserQuestion" && @.state == "input-available")'
    THEN 'question'
  WHEN messages -> -1 ->> 'role' = 'assistant' AND (
    SELECT part ->> 'state' = 'input-available'
    FROM jsonb_array_elements(messages -> -1 -> 'parts') WITH ORDINALITY AS p(part, position)
    WHERE part ->> 'type' = 'step-start' OR
      (part ->> 'type' = 'tool-proposeExerciseBrief' AND part ->> 'state' IN ('input-available','output-available'))
    ORDER BY position DESC LIMIT 1
  ) THEN 'proposal'
  ELSE 'interrupted'
END
WHERE created_exercise_id IS NULL;
