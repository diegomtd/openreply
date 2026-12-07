import { z } from "zod";
import type { InstagramAccount } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { windowState } from "@/lib/broadcast/window";
import { crmWindow } from "@/lib/crm/policy";
import {
  getAllUserMedia,
  getBusinessDiscovery,
  isInstagramHandle,
  getConversationMessages,
  getConversations,
  getFollowerCountSeries,
  getMediaInsights,
  getRecentMediaComments,
  getUserInfo,
  MetaApiError,
  PermissionError,
  sendCommentReply,
  sendDirectMessage,
  sendPrivateReply,
  setCommentHidden,
  createReelContainer,
  getContainerStatus,
  getMediaPermalink,
  getPublishingLimit,
  publishContainer,
  createCarouselContainer,
  TokenExpiredError,
  type InstagramMedia,
} from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import {
  createAutomation,
  getAutomationFunnel,
  listAutomations,
  setAutomationActive,
  updateAutomationFunnel,
} from "@/lib/agent/automations";
import { matchKeywords } from "@/lib/utils/keyword-matcher";

/**
 * Roteador da API de agentes. Fica fora do `route.ts` para ser testável sem
 * Next: recebe método, caminho e corpo, devolve status e JSON.
 *
 * Regras que a API garante, para nenhum agente precisar lembrar delas:
 * - DM só para quem tem a janela de 24h aberta (a pessoa falou por último há
 *   menos de 24h) e não pediu para parar. Isso impede DM fria por construção.
 * - Resposta privada só existe como resposta a um comentário da própria pessoa.
 * - Ocultar comentário é reversível; apagar não existe aqui de propósito.
 */

export type AgentRequest = {
  method: string;
  path: string[];
  query: URLSearchParams;
  body: unknown;
  workspaceId?: string;
  useVerifiedWindow?: boolean;
};

export type AgentResponse = { status: number; body: unknown };

const ok = (body: unknown): AgentResponse => ({ status: 200, body });
const fail = (status: number, error: string): AgentResponse => ({
  status,
  body: { error },
});

const MAX_MEDIA = 100;
const INSIGHTS_CONCURRENCY = 4;

function intParam(query: URLSearchParams, name: string, fallback: number, max: number) {
  const n = Number.parseInt(query.get(name) ?? "", 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

function isVideoLike(m: InstagramMedia) {
  return (
    m.media_type === "VIDEO" ||
    m.media_product_type === "REELS" ||
    m.media_product_type === "STORY"
  );
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

function accountSummary(a: InstagramAccount) {
  return {
    id: a.id,
    instagramId: a.instagramId,
    username: a.username,
    name: a.name,
    connectedAt: a.connectedAt,
    tokenExpiresAt: a.tokenExpiresAt,
    tokenInvalid: a.tokenInvalidAt !== null,
    tokenInvalidReason: a.tokenInvalidReason,
    webhookSubscribed: a.webhookSubscribed,
  };
}

function workspaceFilter(authorizedWorkspaceId?: string) {
  const workspaceId = authorizedWorkspaceId ?? process.env.OPENREPLY_AGENT_WORKSPACE_ID;
  return workspaceId ? { workspaceId } : {};
}

/** Aceita o id interno, o id do Instagram ou o @ da conta. */
async function findAccount(ref: string, workspaceId: string | undefined) {
  const handle = ref.replace(/^@/, "");
  return prisma.instagramAccount.findFirst({
    where: {
      ...workspaceFilter(workspaceId),
      OR: [
        { id: ref },
        { instagramId: ref },
        { username: { equals: handle, mode: "insensitive" } },
      ],
    },
  });
}

const messageBody = z.object({ message: z.string().trim().min(1).max(1000) });
const dmBody = z.object({
  recipientId: z.string().min(1),
  text: z.string().trim().min(1).max(1000),
});
const hideBody = z.object({ hidden: z.boolean().default(true) });

async function listMedia(account: InstagramAccount, token: string, query: URLSearchParams) {
  const limit = intParam(query, "limit", 25, MAX_MEDIA);
  const media = await getAllUserMedia(token, limit);
  const withInsights = query.get("insights") !== "0";
  // retention=1 (banco de conteúdo da Firma): retenção dos Reels e views dos posts de feed.
  // Chamada à parte e por métrica: métrica "em desenvolvimento" da Meta que falhar não derruba as outras.
  const withRetention = withInsights && query.get("retention") === "1";
  let permissionDenied = false;

  const insights = withInsights
    ? await mapLimited(media, INSIGHTS_CONCURRENCY, async (m) => {
        const metrics = isVideoLike(m)
          ? ["views", "reach", "saved", "shares", "total_interactions"]
          : ["reach", "saved", "shares", "total_interactions"];
        try {
          return await getMediaInsights(token, m.id, metrics);
        } catch (err) {
          if (err instanceof PermissionError) permissionDenied = true;
          return null;
        }
      })
    : media.map(() => null);

  const retention = withRetention
    ? await mapLimited(
        media.map((m, index) => ({ m, views: insights[index]?.views })),
        INSIGHTS_CONCURRENCY,
        async ({ m, views }) => {
          const metrics = m.media_product_type === "REELS"
            ? ["ig_reels_avg_watch_time", "reels_skip_rate"]
            : views == null ? ["views"] : [];
          const out: Record<string, number> = {};
          for (const metric of metrics) {
            try {
              Object.assign(out, await getMediaInsights(token, m.id, [metric]));
            } catch {
              // métrica indisponível para este post: segue sem ela
            }
          }
          return out;
        },
      )
    : media.map(() => null);

  return ok({
    account: account.username,
    insightsPermissionDenied: permissionDenied,
    media: media.map((m, i) => ({
      id: m.id,
      caption: m.caption ?? null,
      type: m.media_product_type ?? m.media_type,
      permalink: m.permalink ?? null,
      timestamp: m.timestamp,
      likes: m.like_count ?? 0,
      comments: m.comments_count ?? 0,
      ...(insights[i] ?? {}),
      ...(withRetention
        ? {
            mediaUrl: isVideoLike(m) ? m.media_url ?? null : null,
            avgWatchTimeMs: retention[i]?.ig_reels_avg_watch_time ?? null,
            skipRate: retention[i]?.reels_skip_rate ?? null,
            ...(retention[i]?.views != null ? { views: retention[i]?.views } : {}),
          }
        : {}),
    })),
  });
}

async function listRecentComments(account: InstagramAccount, token: string, query: URLSearchParams) {
  const hours = intParam(query, "hours", 72, 24 * 30);
  const posts = intParam(query, "posts", 10, 50);
  const onlyUnanswered = query.get("unanswered") === "1";
  const sinceMs = Date.now() - hours * 3_600_000;

  const media = (await getAllUserMedia(token, posts)).filter(
    (m) => (m.comments_count ?? 0) > 0
  );
  const perMedia = await mapLimited(media, INSIGHTS_CONCURRENCY, (m) =>
    getRecentMediaComments(token, m.id, sinceMs, 200)
  );

  // Comentário que bate com uma automação ativa é dela: o agente não responde
  // por cima, a não ser que ela tenha falhado (status FAILED).
  const automations = await prisma.automation.findMany({
    where: { instagramAccountId: account.id, isActive: true },
    select: { id: true, name: true, postId: true, matchAnyPost: true, keywords: true, matchAnyWord: true, wholeWordMatch: true },
  });
  const automationFor = (mediaId: string, text: string) => {
    for (const a of automations) {
      if (!a.matchAnyPost && a.postId !== mediaId) continue;
      if (a.matchAnyWord) return { automation: a, keyword: null };
      const hit = matchKeywords(text ?? "", a.keywords, a.wholeWordMatch);
      if (hit.matched) return { automation: a, keyword: hit.matchedKeyword };
    }
    return null;
  };

  const raw = media.flatMap((m, i) =>
    perMedia[i]
      // O próprio dono comentando não é conversa para responder.
      .filter((c) => c.from?.id !== account.instagramId)
      .map((c) => ({ m, c, match: automationFor(m.id, c.text) }))
  );
  const matchedIds = raw.filter((r) => r.match).map((r) => r.c.id);
  const logs = matchedIds.length
    ? await prisma.dmLog.findMany({
        where: { instagramAccountId: account.id, commentId: { in: matchedIds } },
        select: { commentId: true, automationId: true, status: true },
      })
    : [];
  const statusOf = (commentId: string, automationId: string) =>
    logs.find((l) => l.commentId === commentId && l.automationId === automationId)?.status ?? "PENDING";

  const comments = raw.map(({ m, c, match }) => ({
    id: c.id,
    mediaId: m.id,
    permalink: m.permalink ?? null,
    text: c.text,
    from: c.from ?? null,
    timestamp: c.timestamp,
    answered: (c.replies?.data ?? []).some(
      (r) => r.from?.id === account.instagramId
    ),
    automation: match
      ? {
          id: match.automation.id,
          name: match.automation.name,
          keyword: match.keyword,
          status: statusOf(c.id, match.automation.id),
        }
      : null,
  }));

  return ok({
    account: account.username,
    sinceHours: hours,
    comments: (onlyUnanswered ? comments.filter((c) => !c.answered) : comments).sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
    ),
  });
}

function conversationWindow(
  contact: { lastInboundAt: Date | null; lastInboundMessageAt: Date | null } | null | undefined,
  useVerifiedWindow: boolean
) {
  return useVerifiedWindow
    ? crmWindow(contact?.lastInboundMessageAt ?? null, new Date())
    : windowState(contact?.lastInboundAt);
}

async function listConversations(account: InstagramAccount, token: string, useVerifiedWindow: boolean) {
  const raw = await getConversations(token, account.instagramId);
  const igsids = raw
    .map((c) => c.participants?.data?.find((p) => p.id !== account.instagramId)?.id)
    .filter((id): id is string => Boolean(id));
  const contacts = await prisma.contact.findMany({
    where: { instagramAccountId: account.id, igsid: { in: igsids } },
    select: { igsid: true, lastInboundAt: true, lastInboundMessageAt: true, optedOut: true, tags: true },
  });
  const byIgsid = new Map(contacts.map((c) => [c.igsid, c]));

  return ok({
    account: account.username,
    conversations: raw.map((c) => {
      const other = c.participants?.data?.find((p) => p.id !== account.instagramId) ?? null;
      const contact = other ? byIgsid.get(other.id) : undefined;
      const last = c.messages?.data?.[0] ?? null;
      const win = conversationWindow(contact, useVerifiedWindow);
      return {
        id: c.id,
        contact: other ? { id: other.id, username: other.username ?? null } : null,
        updatedTime: c.updated_time ?? null,
        lastMessage: last
          ? {
              text: last.message ?? "",
              fromMe: last.from?.id === account.instagramId,
              createdTime: last.created_time ?? null,
            }
          : null,
        canReply: win.open && !contact?.optedOut,
        windowClosesAt: win.closesAt,
        optedOut: contact?.optedOut ?? false,
        tags: contact?.tags ?? [],
      };
    }),
  });
}

async function getThread(account: InstagramAccount, token: string, conversationId: string) {
  const messages = await getConversationMessages(token, conversationId);
  return ok({
    conversationId,
    messages: messages
      .map((m) => ({
        id: m.id,
        text: m.message ?? "",
        fromMe: m.from?.id === account.instagramId,
        from: m.from ?? null,
        createdTime: m.created_time ?? null,
      }))
      .reverse(),
  });
}

async function sendDm(account: InstagramAccount, body: unknown, useVerifiedWindow: boolean) {
  const parsed = dmBody.safeParse(body);
  if (!parsed.success) return fail(400, "Body must be { recipientId, text }.");
  const { recipientId, text } = parsed.data;

  const contact = await prisma.contact.findUnique({
    where: {
      instagramAccountId_igsid: { instagramAccountId: account.id, igsid: recipientId },
    },
    select: { lastInboundAt: true, lastInboundMessageAt: true, optedOut: true },
  });
  if (contact?.optedOut) return fail(409, "Contact opted out. Not sending.");
  const win = conversationWindow(contact, useVerifiedWindow);
  if (!win.open) {
    return fail(
      409,
      "Messaging window closed: the person has not written in the last 24h. Cold DMs are not allowed."
    );
  }

  const sent = await sendDirectMessage(decryptToken(account.accessToken), account.instagramId, recipientId, text);
  return ok({ sent: true, messageId: sent.message_id, windowClosesAt: win.closesAt });
}

async function commentAction(
  account: InstagramAccount,
  token: string,
  commentId: string,
  action: string,
  body: unknown
) {
  if (action === "hide") {
    const parsed = hideBody.safeParse(body ?? {});
    if (!parsed.success) return fail(400, "Body must be { hidden?: boolean }.");
    await setCommentHidden(token, commentId, parsed.data.hidden);
    return ok({ hidden: parsed.data.hidden });
  }

  const parsed = messageBody.safeParse(body);
  if (!parsed.success) return fail(400, "Body must be { message }.");

  if (action === "reply") {
    const res = await sendCommentReply(token, commentId, parsed.data.message);
    return ok({ replied: true, id: res.id });
  }
  if (action === "private-reply") {
    const res = await sendPrivateReply(token, account.instagramId, commentId, parsed.data.message);
    return ok({ sent: true, messageId: res.message_id });
  }
  return fail(404, `Unknown comment action: ${action}`);
}

async function listContacts(account: InstagramAccount, query: URLSearchParams) {
  const since = query.get("since");
  const sinceDate = since ? new Date(since) : null;
  const contacts = await prisma.contact.findMany({
    where: {
      instagramAccountId: account.id,
      ...(sinceDate && !Number.isNaN(sinceDate.getTime())
        ? { updatedAt: { gte: sinceDate } }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: intParam(query, "limit", 100, 500),
    select: {
      igsid: true,
      username: true,
      name: true,
      firstSeenAt: true,
      lastInboundAt: true,
      optedOut: true,
      tags: true,
      note: true,
      sourceAutomationId: true,
      lastAutomationSentAt: true,
      updatedAt: true,
    },
  });
  return ok({ account: account.username, contacts });
}

// Etiquetas e nota de um contato (13/11): a Firma marca "lead-quente", "cliente"
// etc. e deixa um resumo curto da memória do lead, que aparece na tela Contatos.
// Só etiqueta e nota: optar por sair continua sendo da pessoa ou do dono.
const TAG = /^[a-z0-9][a-z0-9_-]{0,39}$/;
async function tagContact(account: InstagramAccount, igsid: string, body: unknown) {
  const b = (body ?? {}) as { add?: unknown; remove?: unknown; note?: unknown };
  const norm = (v: unknown) => (Array.isArray(v) ? v : []).map((t) => String(t).trim().toLowerCase()).filter((t) => TAG.test(t)).slice(0, 10);
  const add = norm(b.add);
  const remove = new Set(norm(b.remove));
  const found = await prisma.contact.findFirst({ where: { instagramAccountId: account.id, igsid } });
  if (!found) return fail(404, `Contact not found: ${igsid}`);
  const tags = Array.from(new Set([...found.tags.filter((t) => !remove.has(t)), ...add])).slice(0, 30);
  const data: { tags: string[]; note?: string | null } = { tags };
  if (typeof b.note === "string") data.note = b.note.trim().slice(0, 2000) || null;
  const updated = await prisma.contact.update({ where: { id: found.id }, data, select: { igsid: true, username: true, tags: true, note: true } });
  return ok({ contact: updated });
}

async function accountInsights(account: InstagramAccount, token: string, query: URLSearchParams) {
  const days = intParam(query, "days", 30, 30);
  const [profile, series, snapshots] = await Promise.all([
    getUserInfo(token),
    getFollowerCountSeries(token, account.instagramId, days).catch(() => null),
    prisma.followerSnapshot.findMany({
      where: { instagramAccountId: account.id },
      orderBy: { date: "desc" },
      take: 90,
    }),
  ]);
  return ok({
    account: account.username,
    followers: profile.followers_count ?? null,
    followerDeltas: series,
    snapshots,
  });
}

/**
 * Radar: números públicos de um perfil profissional de referência (só leitura).
 * `engagementRate` = (curtidas + comentários) ÷ seguidores; `viewsPerFollower`
 * = views ÷ seguidores, a régua do agente juiz para achar o que furou a bolha.
 */
async function discoverProfile(
  account: InstagramAccount,
  token: string,
  username: string,
  query: URLSearchParams
) {
  if (!isInstagramHandle(username)) return fail(400, `Invalid Instagram username: ${username}`);
  const profile = await getBusinessDiscovery(
    token,
    account.instagramId,
    username,
    intParam(query, "limit", 25, 50)
  );
  const followers = profile.followers_count ?? 0;
  const ratio = (n: number | undefined) =>
    followers > 0 && n !== undefined ? Math.round((n / followers) * 10_000) / 10_000 : null;
  return ok({
    username: profile.username,
    name: profile.name ?? null,
    biography: profile.biography ?? null,
    followers: profile.followers_count ?? null,
    mediaCount: profile.media_count ?? null,
    via: profile.via,
    media: profile.media.map((m) => ({
      id: m.id,
      caption: m.caption ?? null,
      type: m.media_product_type ?? m.media_type ?? null,
      permalink: m.permalink ?? null,
      timestamp: m.timestamp,
      likes: m.like_count ?? null,
      comments: m.comments_count ?? null,
      views: m.view_count ?? null,
      engagementRate: ratio((m.like_count ?? 0) + (m.comments_count ?? 0)),
      viewsPerFollower: ratio(m.view_count),
    })),
  });
}

async function listLogs(query: URLSearchParams, workspaceId: string | undefined) {
  const since = query.get("since");
  const sinceDate = since ? new Date(since) : null;
  const logs = await prisma.dmLog.findMany({
    where: {
      ...workspaceFilter(workspaceId),
      ...(sinceDate && !Number.isNaN(sinceDate.getTime())
        ? { createdAt: { gte: sinceDate } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: intParam(query, "limit", 100, 500),
    select: {
      id: true,
      instagramAccountId: true,
      automationId: true,
      commenterId: true,
      commenterName: true,
      commentText: true,
      matchedKeyword: true,
      status: true,
      dmSentAt: true,
      readAt: true,
      errorMessage: true,
      createdAt: true,
    },
  });
  return ok({ logs });
}

// ── Publicar Reel (15/11) ──
// A Firma só chama isto depois do OK do Diego no vídeo e na legenda; aqui a
// trava é de servidor: sem OPENREPLY_AGENT_CAN_PUBLISH=1 nada vai ao ar.
// Três passos, porque a Meta processa o vídeo antes de deixar publicar:
// POST /publish (cria o contêiner) → GET /publish/:id (status) → POST /publish/:id/go.
const publishBody = z.object({
  videoUrl: z.string().url().max(2000).refine((u) => u.startsWith("https://"), "videoUrl precisa ser https público"),
  caption: z.string().max(2200).default(""),
  shareToFeed: z.boolean().default(true),
  coverUrl: z.string().url().max(2000).nullable().optional(),
  thumbOffsetMs: z.number().int().min(0).max(900_000).nullable().optional(),
  // 26/11: Reel de teste (trial reel da Meta): sai só pra quem não segue até graduar.
  trial: z.enum(["MANUAL", "SS_PERFORMANCE"]).nullable().optional(),
});
// 03/12: carrossel (2 a 10 imagens JPEG em link https público). Mesmo fluxo de 3 passos do Reel.
const carouselBody = z.object({
  imageUrls: z.array(z.string().url().max(2000).refine((u) => u.startsWith("https://"), "imageUrls precisam ser https públicos")).min(2).max(10),
  caption: z.string().max(2200).default(""),
});
const CONTAINER_ID = /^[0-9]{5,30}$/;

export function canPublish(env: NodeJS.ProcessEnv = process.env) {
  return env.OPENREPLY_AGENT_CAN_PUBLISH === "1";
}

export function captionProblem(caption: string) {
  const tags = caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length > 30) return "A Meta aceita no máximo 30 hashtags.";
  const mentions = caption.match(/(^|\s)@[A-Za-z0-9._]+/g) ?? [];
  if (mentions.length > 20) return "A Meta aceita no máximo 20 menções.";
  return null;
}

async function publishStart(account: InstagramAccount, token: string, body: unknown) {
  if (!canPublish()) return fail(403, "Agente não publica aqui (OPENREPLY_AGENT_CAN_PUBLISH desligado).");
  if (body && typeof body === "object" && "imageUrls" in body) {
    const car = carouselBody.safeParse(body);
    if (!car.success) return fail(400, car.error.issues[0]?.message ?? "Corpo inválido.");
    const problemCar = captionProblem(car.data.caption);
    if (problemCar) return fail(400, problemCar);
    const cc = await createCarouselContainer(token, account.instagramId, car.data);
    return ok({ account: account.username, containerId: cc.id, status: "IN_PROGRESS", tipo: "CAROUSEL" });
  }
  const parsed = publishBody.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Corpo inválido.");
  const problem = captionProblem(parsed.data.caption);
  if (problem) return fail(400, problem);
  const c = await createReelContainer(token, account.instagramId, parsed.data);
  return ok({ account: account.username, containerId: c.id, status: "IN_PROGRESS" });
}

async function publishStatus(token: string, containerId: string) {
  if (!CONTAINER_ID.test(containerId)) return fail(400, "containerId inválido.");
  const s = await getContainerStatus(token, containerId);
  return ok({ containerId, status: s.status_code ?? "IN_PROGRESS", detail: s.status ?? null });
}

async function publishGo(account: InstagramAccount, token: string, containerId: string) {
  if (!canPublish()) return fail(403, "Agente não publica aqui (OPENREPLY_AGENT_CAN_PUBLISH desligado).");
  if (!CONTAINER_ID.test(containerId)) return fail(400, "containerId inválido.");
  const s = await getContainerStatus(token, containerId);
  const status = s.status_code ?? "IN_PROGRESS";
  if (status !== "FINISHED") return { status: 409, body: { error: `Contêiner não está pronto (${status}).`, status, detail: s.status ?? null } };
  const m = await publishContainer(token, account.instagramId, containerId);
  const info = await getMediaPermalink(token, m.id).catch(() => ({ id: m.id, permalink: undefined, timestamp: undefined }));
  return ok({ account: account.username, mediaId: m.id, permalink: info.permalink ?? null, publishedAt: info.timestamp ?? null });
}

async function publishLimit(account: InstagramAccount, token: string) {
  const l = await getPublishingLimit(token, account.instagramId);
  return ok({ account: account.username, used: l.quota_usage ?? null, total: l.config?.quota_total ?? null, windowSeconds: l.config?.quota_duration ?? null });
}

export async function handleAgentRequest(req: AgentRequest): Promise<AgentResponse> {
  const { method, path, query, body, workspaceId, useVerifiedWindow = false } = req;
  const [root, accountRef, resource, id, action] = path;

  try {
    if (method === "GET" && root === "accounts" && path.length === 1) {
      const accounts = await prisma.instagramAccount.findMany({
        where: workspaceFilter(workspaceId),
        orderBy: { connectedAt: "asc" },
      });
      return ok({ accounts: accounts.map(accountSummary) });
    }

    if (method === "GET" && root === "logs" && path.length === 1) {
      return await listLogs(query, workspaceId);
    }

    if (root !== "accounts" || !accountRef || !resource) {
      return fail(404, "Not found.");
    }

    const account = await findAccount(decodeURIComponent(accountRef), workspaceId);
    if (!account) return fail(404, `Account not found: ${accountRef}`);
    if (account.tokenInvalidAt) {
      return fail(
        409,
        `Instagram token for @${account.username} is invalid (${account.tokenInvalidReason ?? "reconnect the account"}).`
      );
    }

    if (method === "GET" && resource === "contacts" && !id) {
      return await listContacts(account, query);
    }
    if (method === "POST" && resource === "contacts" && id && action === "tags") {
      return await tagContact(account, decodeURIComponent(id), body);
    }
    // Automações não chamam a Meta: não precisam do token decifrado.
    if (resource === "automations") {
      if (method === "GET" && !id) return await listAutomations(account);
      if (method === "POST" && !id) return await createAutomation(account, body);
      if (method === "GET" && id && !action) return await getAutomationFunnel(account, decodeURIComponent(id));
      if (method === "POST" && id && action === "funnel") {
        return await updateAutomationFunnel(account, decodeURIComponent(id), body);
      }
      if (method === "POST" && id && (action === "pause" || action === "activate")) {
        return await setAutomationActive(account, decodeURIComponent(id), action === "activate");
      }
      return fail(404, "Not found.");
    }

    if (method === "POST" && resource === "messages" && !id) {
      return await sendDm(account, body, useVerifiedWindow);
    }

    const token = decryptToken(account.accessToken);

    if (method === "GET") {
      if (resource === "media" && !id) return await listMedia(account, token, query);
      if (resource === "comments" && !id) return await listRecentComments(account, token, query);
      if (resource === "conversations" && !id) return await listConversations(account, token, useVerifiedWindow);
      if (resource === "conversations" && id) return await getThread(account, token, id);
      if (resource === "insights" && !id) return await accountInsights(account, token, query);
      if (resource === "publish" && id) return await publishStatus(token, decodeURIComponent(id));
      if (resource === "publish-limit" && !id) return await publishLimit(account, token);
      if (resource === "discovery" && id) {
        return await discoverProfile(account, token, decodeURIComponent(id), query);
      }
    }

    if (method === "POST") {
      if (resource === "publish" && !id) return await publishStart(account, token, body);
      if (resource === "publish" && id && action === "go") return await publishGo(account, token, decodeURIComponent(id));
      if (resource === "comments" && id && action) {
        return await commentAction(account, token, id, action, body);
      }
    }

    return fail(404, "Not found.");
  } catch (err) {
    if (err instanceof TokenExpiredError) return fail(409, `Instagram token expired: ${err.message}`);
    if (err instanceof PermissionError) return fail(403, `Meta denied: ${err.message}`);
    if (err instanceof MetaApiError) return fail(502, `Meta API error ${err.code}: ${err.message}`);
    console.error("[agent-api]", err);
    return fail(500, "Internal error.");
  }
}
