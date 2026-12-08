CREATE TABLE "EasyInstagramConnectSession" (
    "id" TEXT PRIMARY KEY,
    "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL UNIQUE,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3)
);
CREATE INDEX "EasyInstagramConnectSession_expiresAt_idx" ON "EasyInstagramConnectSession"("expiresAt");
CREATE INDEX "EasyInstagramConnectSession_workspaceId_userId_idx" ON "EasyInstagramConnectSession"("workspaceId", "userId");

CREATE TABLE "EasyInstagramChannel" (
    "id" TEXT PRIMARY KEY,
    "accountId" TEXT NOT NULL UNIQUE REFERENCES "InstagramAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "signingSecret" TEXT,
    "registeringAt" TIMESTAMP(3),
    "lastEventAt" TIMESTAMP(3)
);

CREATE TABLE "EasyInstagramMessage" (
    "instagramAccountId" TEXT NOT NULL REFERENCES "InstagramAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "metaId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "text" TEXT,
    "fromMe" BOOLEAN NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    PRIMARY KEY ("instagramAccountId", "metaId")
);
CREATE INDEX "EasyInstagramMessage_contactId_sentAt_idx" ON "EasyInstagramMessage"("contactId", "sentAt");
