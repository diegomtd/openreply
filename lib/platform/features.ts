import { createHash } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { allowsAdvancedInstagram } from "@/lib/billing/plans";

export const PLATFORM_FEATURES = {
  EASY_INSTAGRAM: "EasyCoexistence para Instagram",
  DIRECT_WELCOME: "Boas-vindas no Direct",
  INSTAGRAM_LIVE: "Comentários de Live",
  OPENING_AB: "Teste A/B de abertura",
} as const;

export type PlatformFeatureKey = keyof typeof PLATFORM_FEATURES;

export function rolloutIncludesWorkspace(key: string, workspaceId: string, percent: number) {
  if (percent <= 0) return false;
  if (percent >= 100) return true;
  const group = createHash("sha256").update(JSON.stringify([key, workspaceId])).digest().readUInt32BE(0);
  return group / 0x1_0000_0000 < percent / 100;
}

export async function workspaceFeatureEnabled(key: PlatformFeatureKey, workspaceId: string) {
  if (key === "DIRECT_WELCOME" || key === "OPENING_AB") {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }, select: { commercialPlan: true },
    });
    if (!allowsAdvancedInstagram(workspace?.commercialPlan)) return false;
  }
  const feature = await prisma.platformFeature.findUnique({
    where: { key },
    select: {
      enabled: true, percent: true,
      overrides: { where: { workspaceId }, select: { enabled: true }, take: 1 },
    },
  });
  if (!feature) return true;
  if (!feature.enabled) return false;
  return feature.overrides[0]?.enabled ?? rolloutIncludesWorkspace(key, workspaceId, feature.percent);
}
