"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { WORKSPACE_TEAM_ROLES } from "@/lib/workspace-permissions";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { hasPlatformAccess } from "@/lib/platform/access";
import { auditPlatformAction } from "@/lib/platform/audit";
import { platformOfferInput } from "@/lib/platform/offers";

async function requireOperator() {
  const userId = await getCurrentUserId();
  if (!userId || !hasPlatformAccess(userId)) notFound();
  return userId;
}

function finish(status: string, anchor: string): never {
  revalidatePath("/admin");
  redirect("/admin?result=" + status + "#" + anchor);
}

const userPatch = z.object({
  userId: z.string().min(1).max(150),
  name: z.string().trim().max(100),
});

export async function changePlatformUserName(form: FormData) {
  const actorUserId = await requireOperator();
  const input = userPatch.safeParse({ userId: form.get("userId"), name: form.get("name") });
  if (!input.success) finish("invalid", "usuarios");
  const { userId, name } = input.data;
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({ where: { id: userId }, data: { name: name || null } });
    if (!updated.count) return false;
    await auditPlatformAction(tx, { actorUserId, subjectId: userId, action: "user.name.updated" });
    return true;
  });
  finish(changed ? "saved" : "changed", "usuarios");
}

export async function changePlatformUserStatus(form: FormData) {
  const actorUserId = await requireOperator();
  const userId = form.get("userId");
  const change = form.get("change");
  if (typeof userId !== "string" || !userId || (change !== "suspend" && change !== "resume")) {
    finish("invalid", "usuarios");
  }
  if (hasPlatformAccess(userId)) finish("protected", "usuarios");
  const suspend = change === "suspend";
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: userId, suspendedAt: suspend ? null : { not: null } },
      data: { suspendedAt: suspend ? new Date() : null, authVersion: { increment: 1 } },
    });
    if (!updated.count) return false;
    await auditPlatformAction(tx, {
      actorUserId,
      subjectId: userId,
      action: suspend ? "user.suspended" : "user.resumed",
    });
    return true;
  });
  finish(changed ? "saved" : "changed", "usuarios");
}

const memberPatch = z.object({
  memberId: z.string().min(1).max(150),
  from: z.enum(WORKSPACE_TEAM_ROLES),
  role: z.enum(WORKSPACE_TEAM_ROLES),
});

export async function changePlatformMemberRole(form: FormData) {
  const actorUserId = await requireOperator();
  const input = memberPatch.safeParse({
    memberId: form.get("memberId"),
    from: form.get("from"),
    role: form.get("role"),
  });
  if (!input.success) finish("invalid", "usuarios");
  const { memberId, from, role } = input.data;
  if (from === role) finish("saved", "usuarios");
  const outcome = await prisma.$transaction(async (tx) => {
    const member = await tx.workspaceMember.findUnique({
      where: { id: memberId },
      select: { userId: true, workspaceId: true, workspace: { select: { ownerId: true } } },
    });
    if (!member) return "changed";
    if (member.workspace.ownerId === member.userId) return "protected";
    const updated = await tx.workspaceMember.updateMany({
      where: { id: memberId, role: from },
      data: { role },
    });
    if (!updated.count) return "changed";
    await auditPlatformAction(tx, {
      actorUserId,
      subjectId: member.userId,
      workspaceId: member.workspaceId,
      action: "member.role.changed",
      detail: from + " → " + role,
    });
    return "saved";
  });
  finish(outcome, "usuarios");
}

export async function createPlatformOffer(form: FormData) {
  const actorUserId = await requireOperator();
  const input = platformOfferInput.safeParse(Object.fromEntries(form));
  if (!input.success || !input.data.startsAt || !input.data.endsAt) finish("invalid", "ofertas");
  const { title, message, workspaceId, href, startsAt, endsAt } = input.data;
  const created = await prisma.$transaction(async (tx) => {
    if (workspaceId && !(await tx.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } }))) {
      return false;
    }
    const offer = await tx.platformOffer.create({
      data: { title, message, workspaceId: workspaceId || null, href: href || null, startsAt, endsAt },
      select: { id: true },
    });
    await auditPlatformAction(tx, {
      actorUserId,
      workspaceId: workspaceId || null,
      subjectId: offer.id,
      action: "offer.created",
    });
    return true;
  });
  finish(created ? "saved" : "changed", "ofertas");
}

export async function changePlatformOfferStatus(form: FormData) {
  const actorUserId = await requireOperator();
  const id = form.get("offerId");
  const change = form.get("change");
  if (typeof id !== "string" || !id || (change !== "publish" && change !== "pause")) {
    finish("invalid", "ofertas");
  }
  const enabled = change === "publish";
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.platformOffer.updateMany({
      where: { id, enabled: !enabled, ...(enabled ? { endsAt: { gt: new Date() } } : {}) },
      data: { enabled },
    });
    if (!updated.count) return false;
    const offer = await tx.platformOffer.findUniqueOrThrow({
      where: { id },
      select: { workspaceId: true },
    });
    await auditPlatformAction(tx, {
      actorUserId,
      workspaceId: offer.workspaceId,
      subjectId: id,
      action: enabled ? "offer.published" : "offer.paused",
    });
    return true;
  });
  revalidatePath("/", "layout");
  finish(changed ? "saved" : "changed", "ofertas");
}
