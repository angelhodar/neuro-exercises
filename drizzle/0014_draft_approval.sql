ALTER TABLE "exercise_requirement_drafts" DROP CONSTRAINT "exercise_requirement_drafts_exercise_fk";
--> statement-breakpoint
ALTER TABLE "exercise_requirement_drafts" ADD COLUMN "approval_id" uuid;--> statement-breakpoint
ALTER TABLE "exercise_requirement_drafts" ADD CONSTRAINT "exercise_requirement_drafts_exercise_fk" FOREIGN KEY ("created_exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;