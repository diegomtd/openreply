import { prisma } from "@/lib/db/client";
import { auditPlatformAction } from "@/lib/platform/audit";
import { welcomeFlowSchema, type WelcomeFlow } from "./welcome";

export async function getWelcomeConfiguration(workspaceId: string, ref: string) {
  const account = await prisma.instagramAccount.findFirst({
    where: {
      workspaceId,
      OR: [
        { id: ref }, { instagramId: ref },
        { username: { equals: ref.replace(/^@/, ""), mode: "insensitive" } },
      ],
    },
    select: { id: true, username: true, welcomeFlow: true },
  });
  if (!account) return null;
  return {
    id: account.id,
    username: account.username,
    flow: welcomeFlowSchema.safeParse(account.welcomeFlow).data ?? null,
  };
}

export async function setWelcomeConfiguration(
  workspaceId: string, accountId: string, flow: WelcomeFlow, actorUserId: string
) {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.instagramAccount.updateMany({
      where: { id: accountId, workspaceId, ...(flow.enabled ? {
        accessToken: { not: "" },
        workspace: { OR: [{ commercialPlan: null }, { commercialPlan: "VENDAS" as const }] },
      } : {}) },
      data: { welcomeFlow: flow },
    });
    if (!changed.count) return false;
    await auditPlatformAction(tx, {
      actorUserId, workspaceId, subjectId: accountId,
      action: "instagram.welcome.updated", detail: flow.enabled ? "Em operação" : "Pausada",
    });
    return true;
  });
}
