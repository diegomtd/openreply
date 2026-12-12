import { prisma } from "@/lib/db/client";
import { MetaApiError, sendDirectMessage } from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import { isTokenDead, markTokenInvalid } from "@/lib/meta/account-health";
import { crmFollowUpDecision } from "./policy";

const BATCH_SIZE = 8;
const REVIEW_AFTER_MS = 2 * 60_000;

async function runFollowUp(id: string) {
  const claimed = await prisma.crmFollowUp.updateMany({
    where: { id, status: "SCHEDULED", dueAt: { lte: new Date() } },
    data: { status: "SENDING" },
  });
  if (!claimed.count) return;

  const item = await prisma.crmFollowUp.findUnique({
    where: { id },
    include: {
      contact: {
        select: {
          workspace: { select: { commercialPlan: true } },
          igsid: true, workspaceId: true, crmStage: true, crmPaused: true, optedOut: true,
          lastInboundAt: true, lastInboundMessageAt: true,
          instagramAccount: {
            select: { id: true, instagramId: true, workspaceId: true, accessToken: true, tokenInvalidAt: true },
          },
        },
      },
    },
  });
  if (!item || item.status !== "SENDING") return;

  const finish = (data: {
    status: "SENT" | "TASK" | "CANCELLED" | "REVIEW";
    reason?: string;
    metaMessageId?: string;
    sentAt?: Date;
  }) => prisma.crmFollowUp.updateMany({ where: { id, status: "SENDING" }, data });

  const account = item.contact.instagramAccount;
  const decision = crmFollowUpDecision({
    automatic: item.automatic && item.contact.workspace?.commercialPlan !== "ESSENCIAL",
    message: item.message,
    inboundAt: item.inboundAt,
    stage: item.stage,
    contact: item.contact,
    accountReady: account.workspaceId === item.contact.workspaceId && !!account.accessToken && !account.tokenInvalidAt,
    now: new Date(),
  });
  if (decision.status !== "SENDING") {
    await finish(decision);
    return;
  }

  let token: string;
  try {
    token = decryptToken(account.accessToken);
  } catch {
    await finish({ status: "TASK", reason: "Reconecte o Instagram antes de enviar." });
    return;
  }

  let result;
  try {
    result = await sendDirectMessage(
      token, account.instagramId, item.contact.igsid, item.message!,
      AbortSignal.timeout(12_000),
    );
  } catch (error) {
    if (error instanceof MetaApiError) {
      if (isTokenDead(error)) {
        await markTokenInvalid(account.id, "A Meta recusou a credencial no retorno do CRM.");
      }
      await finish({ status: "TASK", reason: "A Meta recusou o envio. Confira a conexão e a conversa na caixa de entrada." });
    } else {
      await finish({ status: "REVIEW", reason: "Envio sem confirmação. Confira a caixa de entrada antes de tentar novamente." });
    }
    return;
  }

  if (!result.message_id) {
    await finish({ status: "REVIEW", reason: "A Meta não retornou o identificador da mensagem." });
    return;
  }
  await finish({ status: "SENT", metaMessageId: result.message_id, sentAt: new Date() });
}

export async function processCrmFollowUps(now = new Date()) {
  // After an interrupted dispatch we cannot know if Meta accepted it.
  // Request human reconciliation instead of retrying an ambiguous send.
  await prisma.crmFollowUp.updateMany({
    where: { status: "SENDING", updatedAt: { lt: new Date(now.getTime() - REVIEW_AFTER_MS) } },
    data: { status: "REVIEW", reason: "Envio interrompido. Confira o Direct antes de tentar de novo." },
  });
  const due = await prisma.crmFollowUp.findMany({
    where: { status: "SCHEDULED", dueAt: { lte: now } },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
    select: { id: true },
  });
  for (const { id } of due) await runFollowUp(id);
}
