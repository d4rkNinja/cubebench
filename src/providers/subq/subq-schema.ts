import { z } from "zod";

export const choiceAnswerSchema = z.object({
  type: z.literal("choice"),
  choice: z.string(),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
  confidence: z.number().min(0).max(1),
});

export const scoreAnswerSchema = z.object({
  type: z.literal("score"),
  score: z.number(),
  legend: z.record(z.string(), z.string()).optional(),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
  confidence: z.number().min(0).max(1),
});

export const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
});

/** Response shape for the solving request, which asks exactly `next_move`. */
export const snapResponseSchema = z.object({
  model: z.string(),
  answers: z.object({
    next_move: choiceAnswerSchema,
  }),
  usage: usageSchema,
});

/** Response shape for the move scoring request, which asks exactly `move_score`. */
export const moveScoreResponseSchema = z.object({
  model: z.string(),
  answers: z.object({
    move_score: scoreAnswerSchema,
  }),
  usage: usageSchema,
});

/** Response shape for a connection test or any other single question. */
export const anyAnswerResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), choiceAnswerSchema),
  usage: usageSchema,
});

export const subqErrorDetailSchema = z.object({
  detail: z.union([
    z.string(),
    z.object({
      error_type: z.string().optional(),
      message: z.string().optional(),
    }),
  ]),
});

export type SnapResponse = z.infer<typeof snapResponseSchema>;
export type AnyAnswerResponse = z.infer<typeof anyAnswerResponseSchema>;
export type ChoiceAnswer = z.infer<typeof choiceAnswerSchema>;
export type ScoreAnswer = z.infer<typeof scoreAnswerSchema>;
