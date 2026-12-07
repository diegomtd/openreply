import { createHash } from "node:crypto";

type Opening = {
  id: string;
  openingDmEnabled: boolean;
  openingDmMessage: string | null;
  openingDmVariantB: string | null;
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
  ])).digest("hex");
}

export function chooseOpeningVariant(campaign: Opening, contact: string) {
  const key = openingTestKey(campaign);
  if (!key) return null;
  const bucket = createHash("sha256").update(JSON.stringify([campaign.id, contact])).digest()[0];
  const variant = bucket < 128 ? "A" : "B";
  return { key, variant, message: variant === "B" ? campaign.openingDmVariantB! : campaign.openingDmMessage! };
}
