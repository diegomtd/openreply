import type { Prisma } from "@/app/generated/prisma/client";

type AuditEntry = {
  actorUserId: string;
  workspaceId?: string | null;
  subjectId: string;
  action: string;
  detail?: string;
};

export function auditPlatformAction(db: Prisma.TransactionClient, entry: AuditEntry) {
  return db.platformAuditEvent.create({ data: entry });
}
