import { z } from "zod";

export const dailyEmailInsightsSchema = z.object({
  feedback: z
    .array(z.string())
    .describe("3 to 5 points on today's plan and on what was checked off yesterday, each one or two short sentences of plain text"),
  suggestions: z
    .array(z.string())
    .describe("3 to 5 suggestions for upcoming plans, drawn from the whole list, each one or two short sentences of plain text"),
});
export type DailyEmailInsightsOutput = z.infer<typeof dailyEmailInsightsSchema>;

export const weeklyReviewSchema = z.object({
  review: z
    .array(z.string())
    .describe("3 to 5 points on the past seven days: what got done, what was left open, and patterns worth noticing, each one or two short sentences of plain text"),
  nextWeek: z
    .array(z.string())
    .describe("3 to 5 suggestions for the coming week, such as which open tasks to move to which day, each one or two short sentences of plain text"),
});
