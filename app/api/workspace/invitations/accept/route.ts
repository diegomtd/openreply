import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { auditPlatformAction } from "@/lib/platform/audit";
import { prisma } from "@/lib/db/client";
import { normalizeInvitationEmail } from "@/lib/workspace-invitations";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) {
    return NextResponse.json(
      { success: false, error: "Sign in with the invited email first" },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : null;
  if (!token) {
    return NextResponse.json(
      { success: false, error: "Missing invitation token" },
      { status: 400 }
    );
  }

  const invitation = await prisma.workspaceInvitation.findUnique({
    where: { token },
    include: { workspace: { select: { name: true } } },
  });
  if (!invitation || invitation.status !== "PENDING") {
    return NextResponse.json(
      { success: false, error: "Invitation is no longer available" },
      { status: 404 }
    );
  }

  if (invitation.expiresAt <= new Date()) {
    await prisma.workspaceInvitation.updateMany({
      where: { id: invitation.id, token, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    return NextResponse.json(
      { success: false, error: "Invitation has expired" },
      { status: 410 }
    );
  }

  if (normalizeInvitationEmail(session.user.email) !== invitation.email) {
    return NextResponse.json(
      { success: false, error: "This invitation is for a different email" },
      { status: 403 }
    );
  }

  const userId = session.user.id;
  const accepted = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const update = await tx.workspaceInvitation.updateMany({
      where: { id: invitation.id, token, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "ACCEPTED", acceptedAt: now },
    });
    if (!update.count) return false;
    await tx.workspaceMember.createMany({
      data: [{ workspaceId: invitation.workspaceId, userId, role: invitation.role }],
      skipDuplicates: true,
    });
    await auditPlatformAction(tx, {
      actorUserId: userId, workspaceId: invitation.workspaceId,
      subjectId: invitation.id, action: "invitation.accepted",
    });
    return true;
  });
  if (!accepted) {
    return NextResponse.json({ success: false, error: "Invitation is no longer available" }, { status: 409 });
  }

  return NextResponse.json({
    success: true,
    data: {
      workspaceName: invitation.workspace.name,
    },
  });
}

