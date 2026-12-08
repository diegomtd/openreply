import { prisma } from "@/lib/db/client";

export async function canConnectInstagramAccount({
  workspaceId,
  instagramId,
}: {
  workspaceId: string;
  instagramId: string;
}) {
  const existingAccount = await prisma.instagramAccount.findUnique({
    where: { instagramId },
    select: { workspaceId: true, accessToken: true },
  });

  if (existingAccount && (existingAccount.workspaceId !== workspaceId || existingAccount.accessToken === "")) {
    return {
      allowed: false,
      reason: "already_connected" as const,
    };
  }

  return {
    allowed: true,
    reason: null,
  };
}

export async function getWorkspaceInstagramAccount(
  workspaceId: string,
  instagramAccountId?: string | null,
  includeEasy = false
) {
  const source = includeEasy ? {} : { accessToken: { not: "" } };
  if (instagramAccountId && instagramAccountId !== "all") {
    return prisma.instagramAccount.findFirst({
      where: { id: instagramAccountId, workspaceId, ...source },
    });
  }

  return prisma.instagramAccount.findFirst({
    where: { workspaceId, ...source },
    orderBy: { connectedAt: "desc" },
  });
}

