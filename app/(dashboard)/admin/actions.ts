"use server";

import { issuePasswordLink, accessOrigin } from "@/lib/auth/activation";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { WORKSPACE_TEAM_ROLES } from "@/lib/workspace-permissions";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { hasPlatformAccess } from "@/lib/platform/access";
import { auditPlatformAction } from "@/lib/platform/audit";
import { PLATFORM_FEATURES, type PlatformFeatureKey } from "@/lib/platform/features";
import { platformOfferInput } from "@/lib/platform/offers";
import { instagramPlanIds, pilotPlanLabel } from "@/lib/billing/plans";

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
  const { title, message, workspaceId, href, startsAt, endsAt, audience } = input.data;
  const created = await prisma.$transaction(async (tx) => {
    if (workspaceId && !(await tx.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } }))) {
      return false;
    }
    const offer = await tx.platformOffer.create({
      data: { title, message, workspaceId: workspaceId || null, href: href || null, startsAt, endsAt, audience },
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


const featureCommand = z.object({
  key: z.string().refine((key) => Object.hasOwn(PLATFORM_FEATURES, key)),
  workspaceId: z.string().trim().max(150).default(""),
  percent: z.coerce.number().int().min(0).max(100).default(100),
  state: z.enum(["on", "off", "inherit"]),
});

export async function changePlatformFeature(form: FormData) {
  const operator = await requireOperator();
  const input = featureCommand.safeParse(Object.fromEntries(form));
  if (!input.success) finish("invalid", "recursos");
  const { workspaceId, percent, state } = input.data;
  const key = input.data.key as PlatformFeatureKey;
  const saved = await prisma.$transaction(async (tx) => {
    if (workspaceId) {
      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } });
      if (!workspace) return false;
      if (state === "inherit") {
        await tx.platformFeatureOverride.deleteMany({ where: { featureKey: key, workspaceId } });
      } else {
        await tx.platformFeature.upsert({ where: { key }, create: { key }, update: {} });
        await tx.platformFeatureOverride.upsert({
          where: { featureKey_workspaceId: { featureKey: key, workspaceId } },
          create: { featureKey: key, workspaceId, enabled: state === "on" },
          update: { enabled: state === "on" },
        });
      }
    } else {
      if (state === "inherit") return false;
      const config = { enabled: state === "on", percent };
      await tx.platformFeature.upsert({ where: { key }, create: { key, ...config }, update: config });
    }
    await auditPlatformAction(tx, {
      actorUserId: operator, subjectId: key, workspaceId: workspaceId || null,
      action: "feature.changed", detail: workspaceId ? state : state + " · " + percent + "%",
    });
    return true;
  });
  finish(saved ? "saved" : "invalid", "recursos");
}

const workspacePlanPatch = z.object({
  workspaceId: z.string().trim().min(1).max(150),
  plan: z.enum(["PILOTO", ...instagramPlanIds]),
});

export async function changePlatformWorkspacePlan(form: FormData) {
  const actorUserId = await requireOperator();
  const input = workspacePlanPatch.safeParse({
    workspaceId: form.get("workspaceId"), plan: form.get("plan"),
  });
  if (!input.success) finish("invalid", "workspaces");

  const { workspaceId, plan } = input.data;
  const commercialPlan = plan === "PILOTO" ? null : plan;
  const changed = await prisma.$transaction(async (tx) => {
    if (commercialPlan) {
      await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;
      if (await tx.instagramAccount.count({ where: { workspaceId } }) > 1) return "multiple";
    }
    const updated = await tx.workspace.updateMany({ where: { id: workspaceId }, data: { commercialPlan } });
    if (!updated.count) return false;
    await auditPlatformAction(tx, {
      actorUserId, workspaceId, subjectId: workspaceId, action: "workspace.plan.changed",
      detail: pilotPlanLabel(commercialPlan),
    });
    return true;
  });
  finish(changed === "multiple" ? "multiple" : changed ? "saved" : "changed", "workspaces");
}

export async function retryRelay(form: FormData) {
  const actorUserId = await requireOperator();
  const id = String(form.get("id") ?? "");
  if (!/^[a-f0-9]{64}$/.test(id)) finish("invalid", "fila-easy");
  const changed = await prisma.$transaction(async (tx) => {
    const result = await tx.easyRelayJob.updateMany({
      where: { id, failedAt: { not: null }, completedAt: null, encrypted: { not: null } },
      data: { failedAt: null, attempts: 0, nextRunAt: new Date() },
    });
    if (!result.count) return false;
    await auditPlatformAction(tx, { actorUserId, subjectId: id, action: "easy.retried" });
    return true;
  });
  finish(changed ? "saved" : "changed", "fila-easy");
}

export async function approvePilot(form: FormData) {
  const actorUserId = await requireOperator();
  if (!accessOrigin()) finish("mailOffline", "inscricoes-piloto");
  const id = String(form.get("id") ?? "");
  const plan = z.enum(instagramPlanIds).safeParse(form.get("plan"));
  if (!id || !plan.success) finish("invalid", "inscricoes-piloto");
  const approved = await prisma.$transaction(async (tx) => {
    const item = await tx.pilotApplication.findUnique({ where: { id } });
    if (!item || item.requestedPlan !== plan.data || item.activatedAt) return null;
    if (item.userId) {
      const owner = await tx.user.findFirst({ where: { id: item.userId, email: item.email, suspendedAt: null } });
      return owner && !owner.passwordHash ? item.email : null;
    }
    if (await tx.user.findUnique({ where: { email: item.email } })) return null;
    const claim = await tx.pilotApplication.updateMany({
      where: { id, approvedAt: null, requestedPlan: plan.data },
      data: { approvedAt: new Date() },
    });
    if (!claim.count) return null;
    const user = await tx.user.create({ data: { email: item.email } });
    const workspace = await tx.workspace.create({
      data: { ownerId: user.id, name: "@" + item.instagramUsername, commercialPlan: plan.data,
        members: { create: { userId: user.id, role: "OWNER" } } },
    });
    await tx.pilotApplication.update({ where: { id }, data: { userId: user.id } });
    await auditPlatformAction(tx, { actorUserId, subjectId: user.id, workspaceId: workspace.id,
      action: "pilot.approved", detail: pilotPlanLabel(plan.data) });
    return item.email;
  }).catch(() => null);
  if (!approved) finish("exists", "inscricoes-piloto");
  const status = await issuePasswordLink(approved).catch(() => "unavailable");
  await auditPlatformAction(prisma, { actorUserId, subjectId: id, action: "pilot.email", detail: status });
  finish(status, "inscricoes-piloto");
}

export async function sendUserRecovery(form: FormData) {
  const actorUserId = await requireOperator();
  const id = String(form.get("userId") ?? "");
  if (!id || hasPlatformAccess(id)) finish("protected", "usuarios");
  const user = await prisma.user.findFirst({ where: { id, suspendedAt: null }, select: { email: true } });
  if (!user?.email) finish("changed", "usuarios");
  const status = await issuePasswordLink(user.email).catch(() => "unavailable");
  await auditPlatformAction(prisma, { actorUserId, subjectId: id, action: "user.recovery", detail: status });
  finish(status, "usuarios");
}
