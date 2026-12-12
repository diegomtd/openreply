CREATE TABLE "EasyRelayJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "channelId" TEXT NOT NULL REFERENCES "EasyInstagramChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "encrypted" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "completedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3)
);
CREATE INDEX "EasyRelayJob_completedAt_failedAt_nextRunAt_idx" ON "EasyRelayJob"("completedAt", "failedAt", "nextRunAt");
CREATE INDEX "EasyRelayJob_channelId_createdAt_idx" ON "EasyRelayJob"("channelId", "createdAt");
