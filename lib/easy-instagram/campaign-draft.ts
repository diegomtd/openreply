import { z } from "zod";

export const textMessage = z.string().trim().min(1).max(1000)
  .refine((text) => new TextEncoder().encode(text).length <= 1000, "Use até 1.000 bytes de texto.");
const keywords = z.array(z.string().trim().min(1).max(50)).min(1).max(10);
const menu = z.array(z.strictObject({
  label: z.string().trim().min(1).max(20),
  reply: textMessage,
})).min(1).max(3).refine((items) =>
  new Set(items.map(({ label }) => label.toLowerCase())).size === items.length, "Use nomes distintos.");

const comment = z.strictObject({
  trigger: z.literal("comment"),
  keywords,
  postId: z.string().regex(/^\d{1,40}$/).optional(),
  publicReply: textMessage.optional(),
});
const direct = z.strictObject({
  trigger: z.literal("direct"),
  keywords,
  followUp: z.strictObject({ minutes: z.number().int().min(1).max(1435), text: textMessage }).optional(),
});
const first = z.strictObject({
  trigger: z.literal("first"),
  choices: menu.optional(),
  followUp: z.strictObject({ minutes: z.number().int().min(1).max(1435), text: textMessage }).optional(),
});

export const easyAutomationDraft = z.strictObject({
  name: z.string().trim().min(1).max(100),
  message: textMessage,
  flow: z.discriminatedUnion("trigger", [comment, direct, first]),
});

export type EasyCampaignDraft = z.infer<typeof easyAutomationDraft>;

export function isEssentialDraft({ flow }: EasyCampaignDraft) {
  return flow.trigger === "comment" || (flow.trigger === "direct" && !flow.followUp);
}

export function parseGuidedDraft(value: string) {
  const text = value.trim();
  if (!text || text.length > 8000) return null;
  const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
  try {
    const parsed = easyAutomationDraft.safeParse(JSON.parse(fenced?.[1] ?? text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
