import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const igId = z.string().regex(/^\d{1,40}$/);
const actor = z.object({ id: igId });
const compactText = z.string().max(5000);

export const easyInstagramEntry = z.object({
  id: igId,
  time: z.number().optional(),
  changes: z.array(z.object({
    field: z.string(),
    value: z.object({
      id: igId.optional(), comment_id: igId.optional(), text: compactText.optional(),
      from: actor.extend({ username: z.string().max(100).optional() }).optional(),
      media: z.object({ id: igId }).optional(), media_id: igId.optional(),
    }),
  })).max(50).optional(),
  messaging: z.array(z.object({
    sender: actor,
    recipient: actor,
    timestamp: z.number().optional(),
    message: z.object({
      mid: z.string().min(1).max(500),
      text: compactText.optional(),
      is_echo: z.boolean().optional(), is_deleted: z.boolean().optional(), is_unsupported: z.boolean().optional(),
      attachments: z.array(z.object({ type: z.string().max(120) })).max(35).optional(),
      referral: z.object({ ref: z.string().max(2500).optional(), ad_id: igId.optional() }).optional(),
    }).optional(),
  })).max(50).optional(),
});

export const easyRelayEnvelope = z.object({
  platform: z.literal("instagram"),
  account_id: z.uuid(),
  external_id: igId,
  entry: easyInstagramEntry,
});

export type EasyInstagramEntry = z.infer<typeof easyInstagramEntry>;

export function verifyEasyRelay(
  raw: string, header: string | null, secret: string, nowMs = Date.now()
) {
  if (!header || header.length > 200 || !secret) return false;
  const parts = header.split(",").map((part) => part.trim());
  if (parts.length !== 2) return false;
  const time = /^t=(\d{10})$/.exec(parts[0])?.[1];
  const signature = /^v1=([a-fA-F0-9]{64})$/.exec(parts[1])?.[1];
  if (!time || !signature || Math.abs(nowMs - Number(time) * 1000) > 5 * 60_000) return false;
  const expected = createHmac("sha256", secret).update(time).update(".").update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export async function readEasyRelayBody(request: Request) {
  const limit = 768 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return null;
  const stream = request.body?.getReader();
  if (!stream) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await stream.cancel();
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size).toString("utf8");
  } finally {
    stream.releaseLock();
  }
}
