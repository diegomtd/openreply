ALTER TABLE "PilotApplication" ADD COLUMN "userId" TEXT REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "sentAt" TIMESTAMP(3), ADD COLUMN "activatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "PilotApplication_userId_key" ON "PilotApplication"("userId");

CREATE TABLE "PasswordLink" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL,
  "authVersion" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "PasswordLink_digest_key" ON "PasswordLink"("digest");
CREATE INDEX "PasswordLink_expiresAt_idx" ON "PasswordLink"("expiresAt");
CREATE INDEX "Contact_workspaceId_instagramAccountId_lastInboundMessageAt_idx" ON "Contact"("workspaceId","instagramAccountId","lastInboundMessageAt");
