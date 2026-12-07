import { z } from "zod";
import { prisma } from "@/lib/db/client";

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
  href: z.string().trim().max(500).refine((value) => !value || isOfferLink(value)),
  startsAt: z.string().transform(brasiliaDate),
  endsAt: z.string().transform(brasiliaDate),
}).refine(({ startsAt, endsAt }) => startsAt && endsAt && startsAt < endsAt);

export function getActivePlatformOffer(workspaceId: string, now = new Date()) {
  const active = { enabled: true, startsAt: { lte: now }, endsAt: { gt: now } };
  const orderBy = [{ startsAt: "desc" }, { id: "desc" }] as const;
  const select = { title: true, message: true, href: true };
  return prisma.platformOffer.findFirst({
    where: { ...active, workspaceId },
    orderBy: [...orderBy],
    select,
  }).then((targeted) => targeted ?? prisma.platformOffer.findFirst({
    where: { ...active, workspaceId: null },
    orderBy: [...orderBy],
    select,
  }));
}
