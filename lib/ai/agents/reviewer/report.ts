import { z } from "zod";

export const MAX_REVIEW_SCREENSHOTS = 6;
export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
export const reviewArtifactId = z.uuid();
const evidenceText = z.string().trim().min(1).max(1200);

export const functionalReviewReportSchema = z.strictObject({
  checks: z
    .array(
      z.strictObject({
        area: z.enum([
          "configuration",
          "activity",
          "completion",
          "results",
          "visual",
        ]),
        evidence: z
          .array(
            z.strictObject({
              artifactId: reviewArtifactId,
              caption: z.string().trim().min(1).max(300),
            })
          )
          .max(MAX_REVIEW_SCREENSHOTS)
          .optional(),
        expected: evidenceText,
        observed: evidenceText,
        status: z.enum(["pass", "fail", "unverified"]),
        steps: z.array(evidenceText).min(1).max(12),
        title: z.string().trim().min(1).max(150),
      })
    )
    .min(1)
    .max(25),
  summary: evidenceText,
});

export type FunctionalReviewReport = z.infer<
  typeof functionalReviewReportSchema
>;
const reviewRunStatus = z.enum(["running", "completed", "failed"]);
export type ReviewRunStatus = z.infer<typeof reviewRunStatus>;

export const reviewRunViewSchema = z.strictObject({
  finishedAt: z.iso.datetime().nullable(),
  generationId: z.int().positive(),
  id: z.uuid(),
  report: functionalReviewReportSchema.nullable(),
  startedAt: z.iso.datetime(),
  status: reviewRunStatus,
});

export type ReviewRunView = z.infer<typeof reviewRunViewSchema>;
