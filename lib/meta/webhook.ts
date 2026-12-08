import { createHmac, timingSafeEqual } from "crypto";

export function verifyWebhookSignature(
  payload: string,
  signature: string | null
): boolean {
  if (!signature) return false;

  // Instagram-Login apps sign webhooks with the Instagram app secret, while
  // Facebook-Login apps use the Facebook app secret. Both belong to the same
  // app, so accept a signature that matches either — this avoids a config
  // guess about which key Meta uses for a given app type.
  const secrets = [
    process.env.FACEBOOK_APP_SECRET,
    process.env.INSTAGRAM_APP_SECRET,
  ].filter((s): s is string => Boolean(s));

  if (secrets.length === 0) {
    throw new Error(
      "FACEBOOK_APP_SECRET or INSTAGRAM_APP_SECRET is required to verify webhooks"
    );
  }

  return secrets.some((secret) => {
    const expected =
      "sha256=" + createHmac("sha256", secret).update(payload).digest("hex");
    try {
      return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    } catch {
      return false;
    }
  });
}

export interface WebhookCommentEvent {
  instagramAccountId: string;
  commentId: string;
  commentText: string;
  commenterId: string;
  commenterName?: string;
  mediaId: string;
  fromLive?: boolean;
}

type Referral = { ref?: string; ad_id?: string };

interface WebhookEntry {
  id: string;
  time: number;
  changes?: Array<{
    field: string;
    value: {
      id?: string;
      comment_id?: string;
      text?: string;
      from?: {
        id?: string;
        username?: string;
      };
      media?: {
        id?: string;
      };
      media_id?: string;
      sender?: { id?: string };
      recipient?: { id?: string };
      referral?: Referral;
    };
  }>;
  messaging?: Array<{
    sender?: { id?: string };
    recipient?: { id?: string };
    timestamp?: number;
    referral?: Referral;
    postback?: { mid?: string; title?: string; payload?: string; referral?: Referral };
    read?: { watermark?: number; seq?: number };
    message?: {
      mid?: string;
      text?: string;
      is_echo?: boolean;
      is_deleted?: boolean;
      is_unsupported?: boolean;
      quick_reply?: { payload?: string };
      referral?: Referral;
      // Uma resposta a story vem como mensagem normal, com o story respondido
      // aqui. É o único jeito de distinguir de um DM comum.
      reply_to?: { story?: { id?: string; url?: string }; mid?: string };
      // Uma menção em story vem sem texto, como anexo do tipo "story_mention".
      attachments?: Array<{
        type?: string;
        payload?: { url?: string };
      }>;
    };
  }>;
}

/**
 * De onde a mensagem veio. Os três chegam pelo mesmo webhook de mensagens, e sem
 * essa distinção uma resposta a story é indistinguível de um DM qualquer.
 */
export type MessageTrigger = "DM" | "STORY_REPLY" | "STORY_MENTION";

export interface WebhookMessageEvent {
  instagramAccountId: string;
  messageId: string;
  messageText: string;
  senderId: string;
  trigger: MessageTrigger;
  sentAtMs?: number;
  quickReply?: string;
  /** Id do story respondido ou mencionado, quando a Meta informa. */
  storyId?: string;
}

export interface WebhookPostbackEvent {
  instagramAccountId: string;
  userId: string;
  payload: string;
  mid?: string;
  sentAtMs?: number;
}

export interface WebhookReadEvent {
  instagramAccountId: string;
  userId: string;
  watermark?: number;
}

interface WebhookPayload {
  object: string;
  entry: WebhookEntry[];
}

export function parseCommentEvents(payload: WebhookPayload): WebhookCommentEvent[] {
  const events: WebhookCommentEvent[] = [];

  if (payload.object !== "instagram") {
    return events;
  }

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "comments" && change.field !== "live_comments") continue;

      const value = change.value;
      const commentId = value?.id ?? value?.comment_id;
      const mediaId = value?.media?.id ?? value?.media_id;
      const commenterId = value?.from?.id;

      if (!entry.id || !commentId || !mediaId || !commenterId) {
        continue;
      }

      // Skip the connected account's own comments and comment replies.
      // A private reply to yourself is rejected by Meta, so queueing one
      // only produces a failed log and wasted retries.
      if (commenterId === entry.id) {
        continue;
      }

      events.push({
        instagramAccountId: entry.id,
        commentId,
        commentText: value.text ?? "",
        commenterId,
        commenterName: value.from?.username,
        mediaId,
        ...(change.field === "live_comments" ? { fromLive: true } : {}),
      });
    }
  }

  return events;
}

/**
 * Parse button-tap postbacks (from an opening DM's button) out of a webhook
 * payload. Each event carries the tapping user's IGSID and our postback payload.
 */
export function parsePostbackEvents(
  payload: WebhookPayload
): WebhookPostbackEvent[] {
  const events: WebhookPostbackEvent[] = [];

  if (payload.object !== "instagram") return events;

  for (const entry of payload.entry ?? []) {
    for (const messaging of entry.messaging ?? []) {
      const postbackPayload = messaging.postback?.payload;
      const userId = messaging.sender?.id;
      const accountId = entry.id ?? messaging.recipient?.id;

      if (!postbackPayload || !userId || !accountId) continue;
      // Ignore echoes of the account's own actions.
      if (userId === accountId) continue;

      events.push({
        instagramAccountId: accountId,
        userId,
        payload: postbackPayload,
        mid: messaging.postback?.mid,
        ...(typeof messaging.timestamp === "number" ? { sentAtMs: messaging.timestamp } : {}),
      });
    }
  }

  return events;
}

/**
 * Parse inbound Instagram messages out of a webhook payload. Three different
 * triggers arrive through this one field, and the worker needs them apart:
 *
 * - `DM` — a plain direct message.
 * - `STORY_REPLY` — a reply to one of the account's stories. Looks exactly like
 *   a DM except for `message.reply_to.story`.
 * - `STORY_MENTION` — the account was mentioned in someone's story. Carries no
 *   text at all, only a `story_mention` attachment, so it is the one case where
 *   an empty message is still an event worth acting on.
 *
 * Echoes (messages the account itself sent, including our own autoreplies),
 * deletions, and text-less messages that are NOT story mentions are dropped
 * here so the worker never sees them — an echo would otherwise let an autoreply
 * containing its own keyword trigger itself.
 */
export function parseMessageEvents(
  payload: WebhookPayload
): WebhookMessageEvent[] {
  const events: WebhookMessageEvent[] = [];

  if (payload.object !== "instagram") return events;

  for (const entry of payload.entry ?? []) {
    for (const messaging of entry.messaging ?? []) {
      const message = messaging.message;
      if (!message) continue;
      if (message.is_echo || message.is_deleted || message.is_unsupported) {
        continue;
      }

      const text = message.text?.trim();
      const quickReply = typeof message.quick_reply?.payload === "string"
        ? message.quick_reply.payload.slice(0, 1000)
        : undefined;
      const messageId = message.mid;
      const senderId = messaging.sender?.id;
      const accountId = entry.id ?? messaging.recipient?.id;

      if (!messageId || !senderId || !accountId) continue;
      // Ignore anything the connected account sent to itself.
      if (senderId === accountId) continue;

      const isStoryMention = (message.attachments ?? []).some(
        (attachment) => attachment.type === "story_mention"
      );
      const repliedStoryId = message.reply_to?.story?.id;

      // A story mention has no text; everything else without text is noise
      // (a sticker, an unsupported attachment) and cannot match a keyword.
      if (!text && !isStoryMention && !quickReply) continue;

      const trigger: MessageTrigger = isStoryMention
        ? "STORY_MENTION"
        : message.reply_to?.story
          ? "STORY_REPLY"
          : "DM";

      events.push({
        instagramAccountId: accountId,
        messageId,
        messageText: text ?? "",
        ...(quickReply ? { quickReply } : {}),
        senderId,
        trigger,
        ...(typeof messaging.timestamp === "number" ? { sentAtMs: messaging.timestamp } : {}),
        ...(repliedStoryId ? { storyId: repliedStoryId } : {}),
      });
    }
  }

  return events;
}

export type WebhookReferral = {
  instagramAccountId: string;
  senderId: string;
  ref: string | null;
  adId: string | null;
};

/** Attribution can travel on the signed message, a postback, or its own event. */
export function parseReferralEvents(payload: WebhookPayload): WebhookReferral[] {
  if (payload.object !== "instagram") return [];
  const events: WebhookReferral[] = [];
  function append(account: string | undefined, sender: string | undefined, referral: Referral | undefined) {
    if (!account || !sender || sender === account || !referral) return;
    const ref = typeof referral.ref === "string" ? referral.ref.trim().slice(0, 200) || null : null;
    const adId = typeof referral.ad_id === "string" && /^\d{1,30}$/.test(referral.ad_id) ? referral.ad_id : null;
    if (ref || adId) events.push({ instagramAccountId: account, senderId: sender, ref, adId });
  }
  for (const entry of payload.entry ?? []) {
    for (const event of entry.messaging ?? []) {
      if (event.message?.is_echo || event.message?.is_deleted) continue;
      append(entry.id ?? event.recipient?.id, event.sender?.id,
        event.message?.referral ?? event.postback?.referral ?? event.referral);
    }
    for (const change of entry.changes ?? []) {
      if (!["messaging_referral", "messaging_referrals"].includes(change.field)) continue;
      append(entry.id ?? change.value.recipient?.id, change.value.sender?.id, change.value.referral);
    }
  }
  return events;
}

/**
 * Parse Instagram DM read receipts. When a user reads an opening DM but does
 * not tap its button, the webhook route uses this to schedule the reveal after
 * a short grace period.
 */
export function parseReadEvents(payload: WebhookPayload): WebhookReadEvent[] {
  const events: WebhookReadEvent[] = [];

  if (payload.object !== "instagram") return events;

  for (const entry of payload.entry ?? []) {
    for (const messaging of entry.messaging ?? []) {
      if (!messaging.read) continue;

      const userId = messaging.sender?.id;
      const accountId = entry.id ?? messaging.recipient?.id;

      if (!userId || !accountId) continue;
      if (userId === accountId) continue;

      events.push({
        instagramAccountId: accountId,
        userId,
        watermark: messaging.read.watermark,
      });
    }
  }

  return events;
}
