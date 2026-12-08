ALTER TABLE "Automation" ADD COLUMN "openingDmVariantB" TEXT;
ALTER TABLE "DmLog"
    ADD COLUMN "openingTestKey" TEXT,
    ADD COLUMN "openingVariant" TEXT,
    ADD COLUMN "openingTappedAt" TIMESTAMP(3);
CREATE INDEX "DmLog_automationId_openingTestKey_openingVariant_idx"
    ON "DmLog"("automationId", "openingTestKey", "openingVariant");
