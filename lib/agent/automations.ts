import { z } from "zod";
import { variantDelayWithinWindow } from "@/lib/funnels/opening-experiment";
import type { InstagramAccount } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { generateReportShareSlug } from "@/lib/reports/share";
import { generateTrackedLinkSlug } from "@/lib/tracking/server";
import { stripSpecialCharacters } from "@/lib/utils/keyword-matcher";

const normalizeKeyword = (k: string) => stripSpecialCharacters(k).toLowerCase();

/**
 * Automações pela API de agentes: o agente de Comentários monta a automação de
 * cada post aprovado (palavra-chave + variações, respostas públicas, DM com link).
 *
 * Travas, para nenhum agente precisar lembrar delas:
 * - Nasce DESLIGADA. Ligar é outra chamada, que só existe com
 *   OPENREPLY_AGENT_CAN_ACTIVATE=1; sem ela, quem liga é o dono no painel.
 * - Só gatilho de comentário em post (específico ou o próximo Reel). Nada de
 *   "qualquer palavra", "qualquer post", DM ou story: é o que mais vira spam.
 * - Frequência nunca é "sempre"; padrão é uma vez por pessoa.
 * - Recusa palavra-chave que outra automação ativa da conta já usa no mesmo post.
 * - Pausar sempre pode; apagar não existe aqui.
 * - Funil (13/11): até 3 passos depois do link (lembrete p/ quem não clicou,
 *   pergunta p/ quem clicou), soma dos atrasos dentro das 24 h da Meta, e o
 *   robô sai da conversa quando a pessoa responde (stopOnReply, padrão ligado):
 *   é aí que a Firma entra com IA, só para quem mostrou interesse.
 */

const MARCA = "Criada pelo agente";

const sequenceSteps = z.array(z.object({
  messageB: z.string().trim().min(1).max(1000).nullable().optional(),
  delayMinutesB: z.number().int().min(0).max(1440).nullable().optional(),
  conditionB: z.enum(["ALWAYS", "NOT_CLICKED", "CLICKED"]).nullable().optional(),
  message: z.string().trim().min(1).max(1000),
  delayMinutes: z.number().int().min(0).max(1440).optional().default(0),
  condition: z.enum(["ALWAYS", "NOT_CLICKED", "CLICKED"]).optional().default("ALWAYS"),
})).max(3).refine(
  variantDelayWithinWindow,
  "A soma dos atrasos do funil passa de 24h (janela de mensagens do Instagram)."
);

export const createBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    postId: z.string().trim().min(1).max(64).optional().nullable(),
    pendingNextReel: z.boolean().optional().default(false),
    keywords: z.array(z.string().trim().min(1).max(50)).min(1).max(10),
    wholeWordMatch: z.boolean().optional().default(true),
    dmMessage: z.string().trim().min(1).max(1000),
    linkUrl: z.string().url().max(2000).optional().nullable(),
    linkButtonLabel: z.string().trim().max(20).optional().nullable(),
    /** Botões extras na DM (ex.: App Store + navegador). A Meta aceita até 3 botões no total. */
    extraLinks: z
      .array(z.object({ url: z.string().url().max(2000), label: z.string().trim().min(1).max(20) }))
      .max(2)
      .optional()
      .default([]),
    publicReplies: z.array(z.string().trim().min(1).max(300)).max(10).optional().default([]),
    requireFollow: z.boolean().optional().default(false),
    followPromptMessage: z.string().trim().max(1000).optional().nullable(),
    followPromptButtonLabel: z.string().trim().max(20).optional().nullable(),
    // 18/11: 1ª DM curta com botão (curiosidade); o toque entrega a dmMessage com o link.
    openingDmMessage: z.string().trim().max(1000).optional().nullable(),
    openingDmVariantB: z.string().trim().min(1).max(640).optional().nullable(),
    bonusMessageB: z.string().trim().min(1).max(1000).nullable().optional(),
    openingDmButtonLabel: z.string().trim().max(20).optional().nullable(),
    sendFrequency: z.enum(["ONCE_PER_CONTACT", "ONCE_PER_POST"]).optional().default("ONCE_PER_CONTACT"),
    steps: sequenceSteps.optional().default([]),
    stopOnReply: z.boolean().optional().default(true),
    /** Também dispara quando a pessoa manda a palavra-chave no direct (estilo ManyChat). */
    dmTrigger: z.boolean().optional().default(false),
    liveCommentTrigger: z.boolean().optional().default(false),
    storyReplyTrigger: z.boolean().optional().default(false),
    storyMentionTrigger: z.boolean().optional().default(false),
  })
  .refine((d) => !d.extraLinks.length || Boolean(d.linkUrl), {
    message: "extraLinks precisa de linkUrl (o primeiro botão).",
  })
  .refine((d) => !(d.postId && d.pendingNextReel) && (
    d.postId || d.pendingNextReel || d.dmTrigger || d.liveCommentTrigger || d.storyReplyTrigger || d.storyMentionTrigger
  ), {
    message: "Escolha um post, o próximo Reel, um gatilho de Direct, Live ou story.",
  })
  .refine((d) => !d.openingDmMessage === !d.openingDmButtonLabel, {
    message: "openingDmMessage e openingDmButtonLabel vão juntos.",
  })
  .refine((d) => !d.requireFollow || (d.followPromptMessage && d.followPromptButtonLabel), {
    message: "requireFollow precisa de followPromptMessage e followPromptButtonLabel.",
  });

export type CreateBody = z.infer<typeof createBody>;
type Result = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Result => ({ status, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

export function agentCanActivate(env: NodeJS.ProcessEnv = process.env) {
  return env.OPENREPLY_AGENT_CAN_ACTIVATE === "1";
}

function summary(a: {
  id: string; name: string; goal: string | null; postId: string | null; pendingNextReel: boolean; keywords: string[];
  isActive: boolean; dmMessage: string; publicReplyMessages: string[]; createdAt: Date; _count?: { dmLogs: number };
}) {
  return {
    id: a.id,
    name: a.name,
    byAgent: a.goal === MARCA,
    postId: a.postId,
    pendingNextReel: a.pendingNextReel,
    keywords: a.keywords,
    isActive: a.isActive,
    dmMessage: a.dmMessage,
    publicReplies: a.publicReplyMessages,
    createdAt: a.createdAt,
    sent: a._count?.dmLogs ?? null,
  };
}

/** Palavras que já disparam outra automação ativa no mesmo post (ou em qualquer post). */
export function keywordConflicts(
  wanted: string[],
  postId: string | null,
  active: { name: string; postId: string | null; matchAnyPost: boolean; matchAnyWord: boolean; keywords: string[] }[]
) {
  const norm = new Set(wanted.map(normalizeKeyword));
  const out: string[] = [];
  for (const a of active) {
    if (!a.matchAnyPost && postId !== null && a.postId !== postId) continue;
    if (!a.matchAnyPost && postId === null) continue; // próximo Reel ainda não tem post: só "qualquer post" colide
    if (a.matchAnyWord) {
      out.push(`"${a.name}" responde qualquer palavra`);
      continue;
    }
    for (const k of a.keywords) if (norm.has(normalizeKeyword(k))) out.push(`"${k}" já é de "${a.name}"`);
  }
  return out;
}

export async function listAutomations(account: InstagramAccount): Promise<Result> {
  const rows = await prisma.automation.findMany({
    where: { instagramAccountId: account.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      _count: { select: { dmLogs: { where: { status: "SENT", dmSentAt: { not: null } } } } },
    },
  });
  const ids = rows.map((row) => row.id);
  const where = { instagramAccountId: account.id, automationId: { in: ids } };
  const comentariosReais = { ...where, commentId: { not: { contains: ":" } } };
  const [comentarios, enviados, botoes] = await Promise.all([
    prisma.dmLog.groupBy({
      by: ["automationId"], where: { ...comentariosReais, status: { not: "SKIPPED_NO_MATCH" } }, _count: { _all: true },
    }),
    prisma.dmLog.groupBy({
      by: ["automationId"], where: { ...comentariosReais, status: "SENT", dmSentAt: { not: null } }, _count: { _all: true },
    }),
    prisma.trackedLink.findMany({
      where: { automationId: { in: ids }, workspaceId: account.workspaceId },
      orderBy: { createdAt: "asc" },
      select: {
        automationId: true, label: true,
        _count: { select: { clicks: { where: { instagramAccountId: account.id } } } },
      },
    }),
  ]);
  const porRegra = <T extends { automationId: string; _count: { _all: number } }>(dados: T[]) =>
    new Map(dados.map((d) => [d.automationId, d._count._all]));
  const totalComentarios = porRegra(comentarios), totalEnviados = porRegra(enviados);
  return ok({
    account: account.username, canActivate: agentCanActivate(), automations: rows.map((row) => {
      const buttons = botoes.filter((b) => b.automationId === row.id).map((b, index) => ({
        label: b.label?.trim() || `Link ${index + 1}`, clicks: b._count.clicks,
      }));
      return { ...summary(row), funnel: {
        commentTriggers: totalComentarios.get(row.id) ?? 0,
        commentDmsSent: totalEnviados.get(row.id) ?? 0,
        linkClicks: buttons.reduce((total, button) => total + button.clicks, 0),
        buttons,
      } };
    }),
  });
}

export async function createAutomation(account: InstagramAccount, body: unknown): Promise<Result> {
  const parsed = createBody.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.issues.map((i) => i.message).join(" "));
  const d = parsed.data;
  if (d.steps.length && (await prisma.workspace.findUnique({
    where: { id: account.workspaceId }, select: { commercialPlan: true },
  }))?.commercialPlan === "ESSENCIAL") return fail(403, "Retornos automáticos exigem o plano Vendas.");
  const postId = d.pendingNextReel ? null : d.postId ?? null;

  const active = await prisma.automation.findMany({
    where: { instagramAccountId: account.id, isActive: true },
    select: { name: true, postId: true, matchAnyPost: true, matchAnyWord: true, keywords: true },
  });
  const conflicts = postId || d.pendingNextReel ? keywordConflicts(d.keywords, postId, active) : [];
  if (conflicts.length) return fail(409, `Palavra-chave em uso: ${conflicts.join("; ")}.`);

  const base = Date.now();
  const created = await prisma.automation.create({
    data: {
      workspaceId: account.workspaceId,
      instagramAccountId: account.id,
      name: d.name,
      goal: MARCA,
      postId,
      pendingNextReel: d.pendingNextReel,
      matchAnyPost: false,
      matchAnyWord: false,
      keywords: Array.from(new Set(d.keywords)),
      wholeWordMatch: d.wholeWordMatch,
      dmMessage: d.dmMessage,
      linkButtonLabel: d.linkUrl ? d.linkButtonLabel || null : null,
      requireFollow: d.requireFollow,
      followPromptMessage: d.requireFollow ? d.followPromptMessage ?? null : null,
      followPromptButtonLabel: d.requireFollow ? d.followPromptButtonLabel ?? null : null,
      openingDmEnabled: Boolean(d.openingDmMessage && d.openingDmButtonLabel),
      openingDmMessage: d.openingDmMessage || null,
      openingDmVariantB: d.openingDmMessage ? d.openingDmVariantB ?? null : null,
      bonusMessageB: d.openingDmVariantB ? d.bonusMessageB ?? null : null,
      openingDmButtonLabel: d.openingDmButtonLabel || null,
      publicReplyEnabled: d.publicReplies.length > 0,
      publicReplyMessages: d.publicReplies,
      publicReplyMessage: d.publicReplies[0] ?? null,
      sendFrequency: d.sendFrequency,
      stopOnReply: d.stopOnReply,
      dmTriggerEnabled: d.dmTrigger,
      liveCommentTriggerEnabled: d.liveCommentTrigger,
      storyReplyTriggerEnabled: d.storyReplyTrigger,
      storyMentionTriggerEnabled: d.storyMentionTrigger,
      ...(d.steps.length
        ? { steps: { create: d.steps.map((step, i) => ({ ...step, order: i + 1 })) } }
        : {}),
      isActive: false,
      reportShareSlug: generateReportShareSlug(),
      ...(d.linkUrl
        ? {
            trackedLinks: {
              // createdAt explícito: o worker ordena os botões por createdAt (o 1º usa linkButtonLabel).
              create: [
                { url: d.linkUrl, label: "Primary campaign link" },
                ...d.extraLinks,
              ].map((l, i) => ({
                workspaceId: account.workspaceId,
                slug: generateTrackedLinkSlug(),
                label: l.label,
                destinationUrl: l.url,
                createdAt: new Date(base + i),
              })),
            },
          }
        : {}),
    },
  });
  return ok({ automation: summary(created), activateWith: agentCanActivate() ? "activate" : "painel (dono liga)" }, 201);
}

export async function setAutomationActive(account: InstagramAccount, automationId: string, active: boolean): Promise<Result> {
  if (active && !agentCanActivate()) {
    return fail(403, "Agente não liga automação aqui (OPENREPLY_AGENT_CAN_ACTIVATE desligado). O dono liga no painel.");
  }
  const found = await prisma.automation.findFirst({ where: { id: automationId, instagramAccountId: account.id } });
  if (!found) return fail(404, `Automation not found: ${automationId}`);
  if (active && (found.postId || found.pendingNextReel || found.matchAnyPost)) {
    const others = await prisma.automation.findMany({
      where: { instagramAccountId: account.id, isActive: true, id: { not: found.id } },
      select: { name: true, postId: true, matchAnyPost: true, matchAnyWord: true, keywords: true },
    });
    const conflicts = keywordConflicts(found.keywords, found.postId, others);
    if (conflicts.length) return fail(409, `Palavra-chave em uso: ${conflicts.join("; ")}.`);
  }
  const updated = await prisma.automation.update({ where: { id: found.id }, data: { isActive: active } });
  return ok({ automation: summary(updated) });
}

export const editFunnelBody = z.strictObject({
  requireFollow: z.boolean().optional(),
  followPromptMessage: z.string().trim().min(1).max(1000).optional(),
  followPromptButtonLabel: z.string().trim().min(1).max(20).optional(),
  openingDmMessage: z.string().trim().min(1).max(1000).nullable().optional(),
  openingDmVariantB: z.string().trim().min(1).max(640).nullable().optional(),
  bonusMessageB: z.string().trim().min(1).max(1000).nullable().optional(),
  openingDmButtonLabel: z.string().trim().min(1).max(20).nullable().optional(),
  steps: sequenceSteps.optional(),
  stopOnReply: z.boolean().optional(),
  liveCommentTriggerEnabled: z.boolean().optional(),
});

const funnelFields = {
  id: true,
  name: true,
  isActive: true,
  postId: true,
  pendingNextReel: true,
  matchAnyPost: true,
  dmTriggerEnabled: true,
  liveCommentTriggerEnabled: true,
  storyReplyTriggerEnabled: true,
  storyMentionTriggerEnabled: true,
  keywords: true,
  dmMessage: true,
  openingDmEnabled: true,
  openingDmMessage: true,
  openingDmVariantB: true,
  bonusMessageB: true,
  openingDmButtonLabel: true,
  requireFollow: true,
  followPromptMessage: true,
  followPromptButtonLabel: true,
  stopOnReply: true,
  steps: {
    orderBy: { order: "asc" as const },
    select: { order: true, message: true, delayMinutes: true, condition: true, messageB: true, delayMinutesB: true, conditionB: true },
  },
} as const;

function automationScope(account: InstagramAccount, id: string) {
  return { id, instagramAccountId: account.id, workspaceId: account.workspaceId };
}

export async function getAutomationFunnel(account: InstagramAccount, id: string): Promise<Result> {
  const automation = await prisma.automation.findFirst({
    where: automationScope(account, id),
    select: funnelFields,
  });
  return automation ? ok({ automation }) : fail(404, "Campanha não encontrada.");
}

export async function updateAutomationFunnel(
  account: InstagramAccount, id: string, body: unknown
): Promise<Result> {
  const parsed = editFunnelBody.safeParse(body);
  if (!parsed.success || !Object.keys(parsed.data).length) {
    return fail(400, "Informe as alterações do funil.");
  }
  const where = automationScope(account, id);
  const current = await prisma.automation.findFirst({ where, select: funnelFields });
  if (!current) return fail(404, "Campanha não encontrada.");
  const { steps, ...config } = parsed.data;
  if (steps?.length && (await prisma.workspace.findUnique({
    where: { id: account.workspaceId }, select: { commercialPlan: true },
  }))?.commercialPlan === "ESSENCIAL") return fail(403, "Retornos automáticos exigem o plano Vendas.");
  const updated = { ...current, ...config };
  if (config.liveCommentTriggerEnabled === false && !updated.postId && !updated.pendingNextReel &&
      !updated.matchAnyPost && !updated.dmTriggerEnabled && !updated.storyReplyTriggerEnabled && !updated.storyMentionTriggerEnabled) {
    return fail(400, "A campanha precisa de pelo menos um gatilho.");
  }
  const openingChanged = config.openingDmMessage !== undefined || config.openingDmButtonLabel !== undefined;
  if (openingChanged && Boolean(updated.openingDmMessage) !== Boolean(updated.openingDmButtonLabel)) {
    return fail(400, "A DM de abertura precisa de mensagem e rótulo do botão.");
  }
  if (updated.requireFollow && !(updated.followPromptMessage && updated.followPromptButtonLabel)) {
    return fail(400, "Preencha a mensagem e o botão da confirmação de seguidor.");
  }

  const automation = await prisma.automation.update({
    where,
    data: {
      ...config,
      ...(openingChanged ? { openingDmEnabled: Boolean(updated.openingDmMessage) } : {}),
      ...(steps ? {
        steps: {
          deleteMany: {},
          create: steps.map((step, i) => ({ ...step, order: i + 1 })),
        },
      } : {}),
    },
    select: funnelFields,
  });
  return ok({ automation });
}
