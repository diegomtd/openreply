CREATE TYPE "CrmStage" AS ENUM ('NEW', 'CONVERSATION', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST');
CREATE TYPE "CrmFollowUpStatus" AS ENUM ('SCHEDULED', 'SENDING', 'SENT', 'TASK', 'DONE', 'CANCELLED', 'REVIEW');

ALTER TABLE "Contact"
  ADD COLUMN "sourceMediaId" TEXT,
  ADD COLUMN "lastInboundMessageAt" TIMESTAMP(3),
  ADD COLUMN "crmStage" "CrmStage",
  ADD COLUMN "crmPaused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "crmAssigneeId" TEXT;

CREATE TABLE "CrmFollowUp" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "contactId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "automatic" BOOLEAN NOT NULL,
  "message" TEXT,
  "inboundAt" TIMESTAMP(3),
  "stage" "CrmStage",
  "status" "CrmFollowUpStatus" NOT NULL DEFAULT 'SCHEDULED',
  "reason" TEXT,
  "metaMessageId" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CrmFollowUp_contactId_fkey"
    FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Contact_workspaceId_crmStage_updatedAt_idx" ON "Contact"("workspaceId", "crmStage", "updatedAt");
CREATE INDEX "CrmFollowUp_status_dueAt_idx" ON "CrmFollowUp"("status", "dueAt");
CREATE INDEX "CrmFollowUp_contactId_createdAt_idx" ON "CrmFollowUp"("contactId", "createdAt");
CREATE UNIQUE INDEX "CrmFollowUp_one_unresolved"
  ON "CrmFollowUp"("contactId")
  WHERE "status" IN ('SCHEDULED', 'SENDING', 'TASK', 'REVIEW');
