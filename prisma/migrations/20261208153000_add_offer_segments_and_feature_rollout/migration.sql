CREATE TYPE "PlatformOfferAudience" AS ENUM ('ALL', 'NO_PROFILE', 'NO_CAMPAIGN', 'OVERDUE_RETURNS');
ALTER TABLE "PlatformOffer" ADD COLUMN "audience" "PlatformOfferAudience" NOT NULL DEFAULT 'ALL';
ALTER TABLE "PlatformOfferActivity" ADD COLUMN "goalReachedAt" TIMESTAMP(3);

CREATE TABLE "PlatformFeature" (
    "key" TEXT PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "percent" INTEGER NOT NULL DEFAULT 100 CHECK ("percent" BETWEEN 0 AND 100),
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "PlatformFeatureOverride" (
    "featureKey" TEXT NOT NULL REFERENCES "PlatformFeature"("key") ON DELETE CASCADE ON UPDATE CASCADE,
    "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    PRIMARY KEY ("featureKey", "workspaceId")
);
CREATE INDEX "PlatformFeatureOverride_workspaceId_idx" ON "PlatformFeatureOverride"("workspaceId");
