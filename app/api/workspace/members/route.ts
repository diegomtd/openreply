import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { WORKSPACE_TEAM_ROLES } from "@/lib/workspace-permissions";
import { auditPlatformAction } from "@/lib/platform/audit";
import { prisma } from "@/lib/db/client";
import {
  buildInvitationUrl,
  generateInvitationToken,
  getInvitationExpiry,
  normalizeInvitationEmail,
} from "@/lib/workspace-invitations";
import {
  type WorkspaceContext,
  canChangeWorkspaceMember,
  canGrantWorkspaceRole,
  canManageWorkspace,
  getCurrentWorkspaceContext,
} from "@/lib/workspace-access";

const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(WORKSPACE_TEAM_ROLES).default("MEMBER"),
});

const updateMemberSchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(WORKSPACE_TEAM_ROLES),
});

const deleteSchema = z.object({
  memberId: z.string().min(1).optional(),
  invitationId: z.string().min(1).optional(),
});

async function getMemberPayload(context: WorkspaceContext) {
  const { workspaceId, role: currentUserRole } = context;
  const [members, invitations] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        role: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
      },
    }),
    canManageWorkspace(currentUserRole) ? prisma.workspaceInvitation.findMany({
      where: {
        workspaceId, status: "PENDING",
        ...(currentUserRole === "ADMIN" ? { role: { in: WORKSPACE_TEAM_ROLES.filter((role) => role !== "ADMIN") } } : {}),
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        role: true,
        token: true,
        expiresAt: true,
        createdAt: true,
      },
    }) : Promise.resolve([]),
  ]);

  return {
    currentUserRole,
    currentUserId: context.userId,
    workspaceOwnerId: context.workspace.ownerId,
    members,
    invitations: invitations.map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      inviteUrl: buildInvitationUrl(invitation.token),
    })),
  };
}

export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  return NextResponse.json({
    success: true,
    data: {
      ...(await getMemberPayload(context)),
    },
  });
}

export async function POST(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  if (!canManageWorkspace(context.role)) {
    return NextResponse.json(
      { success: false, error: "Only owners and admins can invite members" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "Invalid invitation", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { role } = parsed.data;
  if (!canGrantWorkspaceRole(context.role, role)) {
    return NextResponse.json(
      { success: false, error: "Somente o proprietário pode conceder acesso de administrador." },
      { status: 403 }
    );
  }
  const email = normalizeInvitationEmail(parsed.data.email);
  const outcome = await prisma.$transaction(async (tx) => {
    const existingUser = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (existingUser) {
      const added = await tx.workspaceMember.createMany({
        data: [{ workspaceId: context.workspaceId, userId: existingUser.id, role }],
        skipDuplicates: true,
      });
      if (!added.count) return "member-exists";
      await auditPlatformAction(tx, {
        actorUserId: context.userId, workspaceId: context.workspaceId,
        subjectId: existingUser.id, action: "member.added", detail: role,
      });
      return "ok";
    }
    const invitation = await tx.workspaceInvitation.upsert({
      where: {
        workspaceId_email: { workspaceId: context.workspaceId, email },
        ...(context.role === "ADMIN" ? { role: { in: WORKSPACE_TEAM_ROLES.filter((role) => role !== "ADMIN") } } : {}),
      },
      create: {
        workspaceId: context.workspaceId, email, role,
        token: generateInvitationToken(), invitedByUserId: context.userId, expiresAt: getInvitationExpiry(),
      },
      update: {
        role, status: "PENDING", token: generateInvitationToken(),
        invitedByUserId: context.userId, expiresAt: getInvitationExpiry(), acceptedAt: null,
      },
      select: { id: true },
    });
    await auditPlatformAction(tx, {
      actorUserId: context.userId, workspaceId: context.workspaceId,
      subjectId: invitation.id, action: "invitation.created", detail: role,
    });
    return "ok";
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return "invite-exists";
    throw error;
  });
  if (outcome !== "ok") {
    return NextResponse.json(
      { success: false, error: outcome === "member-exists" ? "Esta conta já faz parte do workspace." : "Já existe um convite protegido para o e-mail." },
      { status: 409 }
    );
  }

  return NextResponse.json({
    success: true,
    data: await getMemberPayload(context),
  });
}

export async function PATCH(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  if (!canManageWorkspace(context.role)) {
    return NextResponse.json(
      { success: false, error: "Only owners and admins can update roles" },
      { status: 403 }
    );
  }

  const parsed = updateMemberSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "Invalid member update" },
      { status: 400 }
    );
  }

  const member = await prisma.workspaceMember.findFirst({
    where: { id: parsed.data.memberId, workspaceId: context.workspaceId },
  });
  if (!member || !canChangeWorkspaceMember(context, member) || !canGrantWorkspaceRole(context.role, parsed.data.role)) {
    return NextResponse.json(
      { success: false, error: "Member cannot be updated" },
      { status: 400 }
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.workspaceMember.updateMany({
      where: { id: member.id, workspaceId: context.workspaceId, role: member.role },
      data: { role: parsed.data.role },
    });
    if (result.count && member.role !== parsed.data.role) {
      await auditPlatformAction(tx, {
        actorUserId: context.userId, workspaceId: context.workspaceId,
        subjectId: member.userId, action: "member.role.changed",
        detail: member.role + " → " + parsed.data.role,
      });
    }
    return result.count;
  });
  if (!updated) return NextResponse.json({ success: false, error: "O vínculo foi alterado." }, { status: 409 });

  return NextResponse.json({
    success: true,
    data: await getMemberPayload(context),
  });
}

export async function DELETE(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  if (!canManageWorkspace(context.role)) {
    return NextResponse.json(
      { success: false, error: "Only owners and admins can remove members" },
      { status: 403 }
    );
  }

  const parsed = deleteSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success || Boolean(parsed.data.memberId) === Boolean(parsed.data.invitationId)) {
    return NextResponse.json(
      { success: false, error: "Missing member or invitation ID" },
      { status: 400 }
    );
  }

  if (parsed.data.memberId) {
    const member = await prisma.workspaceMember.findFirst({
      where: { id: parsed.data.memberId, workspaceId: context.workspaceId },
    });
    if (!member || !canChangeWorkspaceMember(context, member)) {
      return NextResponse.json(
        { success: false, error: "Member cannot be removed" },
        { status: 400 }
      );
    }

    const removed = await prisma.$transaction(async (tx) => {
      const result = await tx.workspaceMember.deleteMany({
        where: { id: member.id, workspaceId: context.workspaceId, role: member.role },
      });
      if (result.count) {
        await auditPlatformAction(tx, {
          actorUserId: context.userId, workspaceId: context.workspaceId,
          subjectId: member.userId, action: "member.removed",
        });
      }
      return result.count;
    });
    if (!removed) return NextResponse.json({ success: false, error: "O vínculo foi alterado." }, { status: 409 });
  }

  if (parsed.data.invitationId) {
    const revoked = await prisma.$transaction(async (tx) => {
      const result = await tx.workspaceInvitation.updateMany({
        where: {
          id: parsed.data.invitationId,
          workspaceId: context.workspaceId,
          status: "PENDING",
          ...(context.role === "ADMIN" ? { role: { in: WORKSPACE_TEAM_ROLES.filter((role) => role !== "ADMIN") } } : {}),
        },
        data: { status: "REVOKED" },
      });
      if (result.count && parsed.data.invitationId) {
        await auditPlatformAction(tx, {
          actorUserId: context.userId, workspaceId: context.workspaceId,
          subjectId: parsed.data.invitationId, action: "invitation.revoked",
        });
      }
      return result.count;
    });
    if (!revoked) return NextResponse.json({ success: false, error: "Convite protegido ou indisponível." }, { status: 409 });
  }

  return NextResponse.json({
    success: true,
    data: await getMemberPayload(context),
  });
}
