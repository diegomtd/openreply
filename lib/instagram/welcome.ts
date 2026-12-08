import { z } from "zod";

const message = z.string().trim().min(1).max(1000)
  .refine((text) => new TextEncoder().encode(text).length <= 1000, "A mensagem ultrapassa o limite do Instagram.");

export const welcomeChoiceSchema = z.strictObject({
  label: z.string().trim().min(1).max(20),
  response: message,
  tag: z.string().trim().max(40).optional(),
});
export const welcomeChoicesSchema = z.array(welcomeChoiceSchema).min(1).max(3);
export const welcomeFlowSchema = z.strictObject({
  enabled: z.boolean(),
  message,
  choices: welcomeChoicesSchema,
});
export type WelcomeFlow = z.infer<typeof welcomeFlowSchema>;

export const WELCOME_REPLY_PREFIX = "anzol_welcome:";

export function welcomeReplyIndex(payload: string) {
  if (!payload.startsWith(WELCOME_REPLY_PREFIX)) return null;
  const suffix = payload.slice(WELCOME_REPLY_PREFIX.length);
  return /^[0-2]$/.test(suffix) ? Number(suffix) : null;
}
