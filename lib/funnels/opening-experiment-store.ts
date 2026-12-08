import { prisma } from "@/lib/db/client";
import { openingTestKey } from "./opening-experiment";

export async function openingExperimentStats(workspaceId: string, automation: Parameters<typeof openingTestKey>[0]) {
  const openingTest = openingTestKey(automation);
  if (!openingTest) return null;
  const stats = await prisma.dmLog.groupBy({
    by: ["openingVariant", "experimentStage"],
    where: { workspaceId, automationId: automation.id, openingTestKey: openingTest, status: "SENT" },
    _count: { _all: true, readAt: true, openingTappedAt: true },
  });
  return ["A", "B"].map((variant) => {
    const forVariant = stats.filter((row) => row.openingVariant === variant);
    const counts = forVariant.find((row) => row.experimentStage === null)?._count;
    const sent = counts?._all ?? 0;
    const taps = counts?.openingTappedAt ?? 0;
    return {
      variant, sent, read: counts?.readAt ?? 0, taps, tapRate: sent ? taps * 100 / sent : null,
      bonuses: forVariant.find((row) => row.experimentStage === "BONUS")?._count._all ?? 0,
      followUps: forVariant.find((row) => row.experimentStage === "FOLLOW_UP")?._count._all ?? 0,
    };
  });
}
