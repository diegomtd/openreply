import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { WORKSPACE_TEAM_ROLES } from "@/lib/workspace-permissions";
import { Prisma } from "@/app/generated/prisma/client";
import { auditPlatformAction } from "@/lib/platform/audit";
import { prisma } from "@/lib/db/client";
import { generateTemporaryPassword, hashPassword } from "@/lib/auth/password";
import { normalizeInvitationEmail } from "@/lib/workspace-invitations";
import {
  canGrantWorkspaceRole,
  canManageWorkspace,
  getCurrentWorkspaceContext,
} from "@/lib/workspace-access";

/** Cria uma conta nova e entrega a senha temporária uma única vez na resposta. */

const directAccessSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(WORKSPACE_TEAM_ROLES).default("MEMBER"),
});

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
      { success: false, error: "Only owners and admins can create direct access" },
      { status: 403 }
    );
  }

  const parsed = directAccessSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!canGrantWorkspaceRole(context.role, parsed.data.role)) {
    return NextResponse.json(
      { success: false, error: "Somente o proprietário pode conceder acesso de administrador." },
      { status: 403 }
    );
  }

  const email = normalizeInvitationEmail(parsed.data.email);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  try {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, name: parsed.data.name, passwordHash },
        select: { id: true },
      });
      await tx.workspaceMember.create({
        data: { workspaceId: context.workspaceId, userId: user.id, role: parsed.data.role },
      });
      await auditPlatformAction(tx, {
        actorUserId: context.userId,
        workspaceId: context.workspaceId,
        subjectId: user.id,
        action: "member.direct_access.created",
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "Este e-mail já tem uma conta. Use a opção de adicionar membro." },
        { status: 409 }
      );
    }
    throw error;
  }

  return NextResponse.json({
    success: true,
    data: { email, temporaryPassword },
  });
}
