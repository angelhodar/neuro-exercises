CREATE TABLE "exercise_functional_reviews" (
	"artifacts" jsonb,
	"checkpoint_blob_key" varchar(500) NOT NULL,
	"finished_at" timestamp with time zone,
	"generation_id" integer NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"report" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text NOT NULL,
	CONSTRAINT "exercise_functional_reviews_state_check" CHECK (("exercise_functional_reviews"."status" = 'running' AND "exercise_functional_reviews"."finished_at" IS NULL AND "exercise_functional_reviews"."report" IS NULL AND "exercise_functional_reviews"."artifacts" IS NULL)
        OR ("exercise_functional_reviews"."status" = 'completed' AND "exercise_functional_reviews"."finished_at" IS NOT NULL AND "exercise_functional_reviews"."report" IS NOT NULL AND "exercise_functional_reviews"."artifacts" IS NOT NULL)
        OR ("exercise_functional_reviews"."status" = 'failed' AND "exercise_functional_reviews"."finished_at" IS NOT NULL AND "exercise_functional_reviews"."report" IS NULL AND "exercise_functional_reviews"."artifacts" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "exercise_functional_reviews" ADD CONSTRAINT "exercise_functional_reviews_generation_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."exercise_chat_generation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exercise_functional_reviews_generation_idx" ON "exercise_functional_reviews" USING btree ("generation_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "exercise_functional_reviews_running_idx" ON "exercise_functional_reviews" USING btree ("generation_id") WHERE "exercise_functional_reviews"."status" = 'running';
