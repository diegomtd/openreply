import { prisma } from "@/lib/db/client";
import { decryptToken } from "@/lib/meta/oauth";
import { easyRelayEnvelope } from "./relay";
import { saveEasyInstagramEvents } from "./inbox";

const pending = { failedAt: null, completedAt: null };
const maxAttempts = 8;

// Um item por canal a cada seleção. Um item em processamento ou em espera
// bloqueia os posteriores do mesmo canal, inclusive uma exclusão de mensagem.
export async function processEasyRelayJobs() {
  for (let round = 0; round < 6; round++) {
    const due = await prisma.$queryRaw<{ id: string; attempts: number }[]>`
      SELECT j.id, j.attempts FROM "EasyRelayJob" j
      WHERE j."nextRunAt" <= CURRENT_TIMESTAMP AND j."completedAt" IS NULL AND j."failedAt" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "EasyRelayJob" p WHERE p."channelId" = j."channelId"
            AND p."completedAt" IS NULL AND p."failedAt" IS NULL
            AND (p."createdAt", p.id) < (j."createdAt", j.id)
        )
      ORDER BY j."nextRunAt", j.id LIMIT 4`;
    if (!due.length) return;
    await Promise.all(due.map(async ({ id, attempts }) => {
      const claimed = await prisma.easyRelayJob.updateMany({
        where: { id, attempts, ...pending, nextRunAt: { lte: new Date() } },
        data: { attempts: { increment: 1 }, nextRunAt: new Date(Date.now() + 120_000) },
      });
      if (!claimed.count) return;
      const where = { id, attempts: attempts + 1, ...pending };
      const job = await prisma.easyRelayJob.findFirst({
        where, select: {
          channelId: true, encrypted: true, createdAt: true,
          channel: { select: { account: { select: {
            id: true, workspaceId: true, instagramId: true, workspace: { select: { optOutKeywords: true } },
          } } } },
        },
      });
      if (!job) return;
      const { account } = job.channel;
      try {
        const input = easyRelayEnvelope.parse(JSON.parse(decryptToken(job.encrypted ?? "")));
        if (input.account_id !== job.channelId || input.external_id !== account.instagramId ||
            input.entry.id !== account.instagramId) throw new Error("Canal divergente");
        await saveEasyInstagramEvents(account, input.entry, job.createdAt);
        await prisma.easyRelayJob.updateMany({ where, data: { completedAt: new Date(), encrypted: null } });
      } catch {
        if (attempts + 1 < maxAttempts) {
          await prisma.easyRelayJob.updateMany({
            where, data: { nextRunAt: new Date(Date.now() + 5000 * 2 ** attempts) },
          });
          return;
        }
        await prisma.$transaction(async (tx) => {
          const failed = await tx.easyRelayJob.updateMany({ where, data: { failedAt: new Date() } });
          if (failed.count) await tx.operationalEvent.create({
            data: { source: "SYSTEM", level: "ERROR", workspaceId: account.workspaceId,
              message: "Evento da EasyCoexistence pendente de revisão após oito tentativas.",
              payload: { instagramAccountId: account.id, jobId: id } },
          });
        });
      }
    }));
  }
}
