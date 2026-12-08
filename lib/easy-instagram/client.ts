import { z } from "zod";

const endpoint = "https://easycoexistence.com/api/v1";
const providerId = z.string().min(1).max(150).regex(/^[a-zA-Z0-9_-]+$/);
export const channelIdSchema = z.uuid();

export class EasyInstagramError extends Error {
  constructor(public readonly status: number) {
    super("A EasyCoexistence recusou a operação.");
  }
}

export function existingEasyKey() {
  return process.env.ANZOL_EASY_API_KEY?.trim() || null;
}

export async function easyRequest(path: string, method = "GET", body?: object): Promise<unknown> {
  const key = existingEasyKey();
  if (!key) throw new EasyInstagramError(503);
  const reply = await fetch(endpoint + path, {
    method,
    headers: {
      authorization: "Bearer " + key,
      accept: "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12_000),
    redirect: "error",
    cache: "no-store",
  }).catch(() => { throw new EasyInstagramError(502); });
  if (!reply.ok) throw new EasyInstagramError(reply.status);
  return reply.status === 204 ? null : reply.json();
}

export const connectSessionId = providerId;
const session = z.object({
  id: providerId, status: z.string(), channel: z.string(),
  external_ref: z.string(), channel_id: channelIdSchema.nullable().optional(),
});
const hostedSession = session.extend({ url: z.url(), expires_at: z.iso.datetime({ offset: true }) });

export async function requestEasyConnectSession(redirectUrl: string, externalRef: string) {
  const parsed = hostedSession.parse(await easyRequest("/connect-sessions", "POST", {
    channel: "instagram", redirect_url: redirectUrl, external_ref: externalRef, partner_name: "Anzol",
  }));
  const url = new URL(parsed.url);
  if (url.origin !== "https://easycoexistence.com" || parsed.external_ref !== externalRef || parsed.channel !== "instagram") {
    throw new EasyInstagramError(502);
  }
  return parsed;
}

export async function readEasyConnectSession(id: string) {
  return session.parse(await easyRequest("/connect-sessions/" + encodeURIComponent(id)));
}

const instagramChannel = z.object({
  id: channelIdSchema, channel: z.literal("instagram"), external_ref: z.string().nullable(),
  external_id: z.string().regex(/^\d{1,40}$/), username: z.string().min(1).max(100),
  status: z.string(), token_ready: z.boolean(), webhook_url: z.string().nullable().optional(),
});

export async function readEasyInstagramChannel(id: string) {
  return instagramChannel.parse(await easyRequest("/channels/" + encodeURIComponent(id)));
}

export async function setEasyInstagramWebhook(id: string, url: string) {
  const result = await easyRequest("/channels/" + encodeURIComponent(id) + "/webhook", "PUT", { url });
  return z.object({ signing_secret: z.string().min(16).max(200) }).parse(result).signing_secret;
}
