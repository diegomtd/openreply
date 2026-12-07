CREATE TABLE "PlatformOfferActivity" (
    "offerId" TEXT NOT NULL REFERENCES "PlatformOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clickedAt" TIMESTAMP(3),
    CONSTRAINT "PlatformOfferActivity_pkey" PRIMARY KEY ("offerId", "userId")
);
CREATE INDEX "PlatformOfferActivity_userId_idx" ON "PlatformOfferActivity"("userId");
