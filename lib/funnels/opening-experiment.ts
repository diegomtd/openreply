import { createHash } from "node:crypto";
import type { StepCondition } from "./sequence";

type Opening = {
  id: string;
  openingDmEnabled: boolean;
  openingDmMessage: string | null;
  openingDmVariantB: string | null;
  bonusMessageB?: string | null;
  openingDmButtonLabel: string | null;
  requireFollow: boolean;
};

export function openingTestKey(campaign: Opening) {
  if (!campaign.openingDmEnabled || !campaign.openingDmMessage || !campaign.openingDmButtonLabel ||
      !campaign.openingDmVariantB || campaign.openingDmVariantB.trim() === campaign.openingDmMessage.trim()) {
    return null;
  }
  return createHash("sha256").update(JSON.stringify([
    campaign.openingDmMessage, campaign.openingDmVariantB, campaign.openingDmButtonLabel, campaign.requireFollow,
    ...(campaign.bonusMessageB ? [campaign.bonusMessageB] : []),
  ])).digest("hex");
}

export function chooseOpeningVariant(campaign: Opening, contact: string) {
  const key = openingTestKey(campaign);
  if (!key) return null;
  const bucket = createHash("sha256").update(JSON.stringify([campaign.id, contact])).digest()[0];
  const variant = bucket < 128 ? "A" : "B";
  return { key, variant, message: variant === "B" ? campaign.openingDmVariantB! : campaign.openingDmMessage! };
}


export type CampaignVariant = { key: string; variant: "A" | "B" };

export function pickVariantStep<T extends {
  message: string; delayMinutes: number; condition: StepCondition;
  messageB?: string | null; delayMinutesB?: number | null; conditionB?: StepCondition | null;
}>(step: T, experiment?: CampaignVariant) {
  return experiment?.variant === "B" ? {
    ...step, message: step.messageB || step.message,
    delayMinutes: step.delayMinutesB ?? step.delayMinutes,
    condition: step.conditionB ?? step.condition,
  } : step;
}

export function variantDelayWithinWindow(steps: { delayMinutes?: number; delayMinutesB?: number | null }[]) {
  return steps.reduce((sum, step) => sum + (step.delayMinutes ?? 0), 0) <= 1440 &&
    steps.reduce((sum, step) => sum + (step.delayMinutesB ?? step.delayMinutes ?? 0), 0) <= 1440;
}
