import { prisma } from "@/lib/db/client";
import type { Prisma } from "@/app/generated/prisma/client";

// Uma vaga por plano comercial. Empresas legadas ficam intactas até a migração.
export async function withProfileSlot(workspaceId: string, instagramId: string,
  create: (tx: Prisma.TransactionClient) => Promise<void>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;
    const workspace = await tx.workspace.findUnique({
      where: { id: workspaceId },
      select: { commercialPlan: true, instagramAccounts: { select: { instagramId: true } } },
    });
    if (!workspace) return false;
    const same = workspace.instagramAccounts.some(account => account.instagramId === instagramId);
    if (workspace.commercialPlan && workspace.instagramAccounts.length && !same) return false;
    await create(tx);
    return true;
  });
}
