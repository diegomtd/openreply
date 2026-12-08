ALTER TABLE "InstagramAccount" ADD COLUMN "welcomeFlow" JSONB;
ALTER TABLE "Contact"
    ADD COLUMN "firstDirectMessageId" TEXT,
    ADD COLUMN "welcomeChoices" JSONB,
    ADD COLUMN "welcomeSentAt" TIMESTAMP(3),
    ADD COLUMN "welcomeSelection" TEXT,
    ADD COLUMN "welcomeSelectedAt" TIMESTAMP(3);

-- Past conversations are already known, even if a welcome is enabled later.
UPDATE "Contact" SET "firstDirectMessageId" = 'legacy' WHERE "lastInboundAt" IS NOT NULL;
