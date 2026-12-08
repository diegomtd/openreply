import type { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/client";

type AuditParams = Record<string, string | string[] | undefined>;

function value(params: AuditParams, field: string, length = 150) {
  const raw = params[field];
  return typeof raw === "string" ? raw.trim().slice(0, length) : "";
}

function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00-03:00");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function auditSearch(params: AuditParams) {
  return {
    workspace: value(params, "workspace"),
    actor: value(params, "actor"),
    action: value(params, "action"),
    from: value(params, "from", 10),
    to: value(params, "to", 10),
  };
}

export async function auditWhere(filters: ReturnType<typeof auditSearch>): Promise<Prisma.PlatformAuditEventWhereInput> {
  const from = day(filters.from);
  const to = day(filters.to);
  const people = filters.actor ? await prisma.user.findMany({
    where: { OR: [
      { name: { contains: filters.actor, mode: "insensitive" } },
      { email: { contains: filters.actor, mode: "insensitive" } },
    ] },
    select: { id: true },
    take: 200,
  }) : [];
  return {
    ...(filters.workspace ? { workspaceId: filters.workspace } : {}),
    ...(filters.actor ? {
      OR: [
        { actorUserId: { equals: filters.actor, mode: "insensitive" } },
        { actorUserId: { in: people.map((person) => person.id) } },
      ],
    } : {}),
    ...(filters.action ? { action: { contains: filters.action, mode: "insensitive" } } : {}),
    ...(from || to ? { createdAt: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lt: new Date(to.getTime() + 24 * 60 * 60 * 1000) } : {}),
    } } : {}),
  };
}

export async function auditActorLabels(events: { actorUserId: string }[]) {
  const actorIds = [...new Set(events.map(({ actorUserId }) => actorUserId))];
  const people = await prisma.user.findMany({
    where: { id: { in: actorIds } }, select: { id: true, name: true, email: true },
  });
  return new Map(people.map((person) => [person.id, person.name || person.email || person.id]));
}

export function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\r\n\t]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
