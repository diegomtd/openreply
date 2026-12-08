import { z } from "zod";
import { prisma } from "@/lib/db/client";

export const OFFER_AUDIENCES = {
  ALL: "Todos",
  NO_PROFILE: "Sem perfil do Instagram conectado",
  NO_CAMPAIGN: "Sem campanha ativa",
  OVERDUE_RETURNS: "Com retornos vencidos no CRM",
} as const;

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function brasiliaDate(value: string) {
  if (!DATE_TIME.test(value)) return null;
  const date = new Date(value + ":00-03:00");
  if (!Number.isFinite(date.getTime())) return null;
  const local = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 16) === value ? date : null;
}

function isOfferLink(value: string) {
  if (/^\/(?![\/\\])[^\s\\]*$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const platformOfferInput = z.object({
  title: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(400),
  workspaceId: z.string().max(150),
  audience: z.enum(["ALL", "NO_PROFILE", "NO_CAMPAIGN", "OVERDUE_RETURNS"]).default("ALL"),
  href: z.string().trim().max(500).refine((value) => !value || isOfferLink(value)),
  startsAt: z.string().transform(brasiliaDate),
  endsAt: z.string().transform(brasiliaDate),
}).refine(({ startsAt, endsAt }) => startsAt && endsAt && startsAt < endsAt);

export async function getActivePlatformOffer(workspaceId: string, userId: string, now = new Date()) {
  const offers = await prisma.platformOffer.findMany({
    where: {
      enabled: true, startsAt: { lte: now }, endsAt: { gt: now },
      OR: [{ workspaceId }, { workspaceId: null }],
      activity: { none: { userId, goalReachedAt: { not: null } } },
    },
    orderBy: [{ workspaceId: { sort: "asc", nulls: "last" } }, { startsAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true, message: true, href: true, audience: true },
  });
  const segments = new Set(offers.map(({ audience }) => audience));
  const [profile, campaign, late] = await Promise.all([
    segments.has("NO_PROFILE") ? prisma.instagramAccount.findFirst({
      where: { workspaceId, tokenInvalidAt: null, webhookSubscribed: true },
      select: { id: true },
    }) : undefined,
    segments.has("NO_CAMPAIGN") ? prisma.automation.findFirst({ where: { workspaceId, isActive: true }, select: { id: true } }) : undefined,
    segments.has("OVERDUE_RETURNS") ? prisma.crmFollowUp.findFirst({
      where: { contact: { workspaceId }, status: { in: ["TASK", "REVIEW", "SCHEDULED"] }, dueAt: { lte: now } },
      select: { id: true },
    }) : undefined,
  ]);
  const matches = { ALL: true, NO_PROFILE: !profile, NO_CAMPAIGN: !campaign, OVERDUE_RETURNS: Boolean(late) };
  const complete = offers.filter(({ audience }) => !matches[audience]).map(({ id }) => id);
  if (complete.length) {
    await prisma.platformOfferActivity.updateMany({
      where: { userId, offerId: { in: complete }, goalReachedAt: null },
      data: { goalReachedAt: now },
    });
  }
  return offers.find(({ audience }) => matches[audience]) ?? null;
}
