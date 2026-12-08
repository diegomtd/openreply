import { releaseWorkspaceDMReservation, reserveWorkspaceDMSend } from "@/lib/billing/usage";
import { workspaceFeatureEnabled } from "@/lib/platform/features";
import { crmWindow } from "@/lib/crm/policy";
import { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { isTokenDead, markTokenInvalid } from "@/lib/meta/account-health";
import { MetaApiError, sendDirectMessage, sendDirectMessageWithChoices } from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import {
  WELCOME_REPLY_PREFIX, welcomeChoicesSchema, welcomeFlowSchema, welcomeReplyIndex,
} from "./welcome";

type Interaction = {
  accountId: string;
  workspaceId: string;
  contactId: string;
  senderId: string;
  inboundAt: Date;
};

async function welcomeAccount(input: Interaction) {
  const now = new Date();
  if (!crmWindow(input.inboundAt, now).open || !(await workspaceFeatureEnabled("DIRECT_WELCOME", input.workspaceId))) return null;
  const account = await prisma.instagramAccount.findFirst({
    where: {
      id: input.accountId, workspaceId: input.workspaceId, tokenInvalidAt: null,
      OR: [{ tokenExpiresAt: null }, { tokenExpiresAt: { gt: now } }],
    },
    select: { accessToken: true, instagramId: true, welcomeFlow: true },
  });
  const flow = welcomeFlowSchema.safeParse(account?.welcomeFlow).data;
  return account && flow?.enabled ? { ...account, flow } : null;
}

function note(input: Interaction, message: string, level: "WARNING" | "ERROR") {
  return prisma.operationalEvent.create({
    data: {
      workspaceId: input.workspaceId, source: "WORKER", level, message,
      payload: { contactId: input.contactId, instagramAccountId: input.accountId },
    },
  });
}

async function deliver(
  input: Interaction,
  encryptedToken: string,
  send: (token: string) => Promise<unknown>
) {
  let token;
  try {
    token = decryptToken(encryptedToken);
  } catch {
    await note(input, "Boas-vindas · credencial indisponível. Reconecte o Instagram.", "ERROR");
    return null;
  }
  if (!crmWindow(input.inboundAt, new Date()).open) return null;
  const usage = await reserveWorkspaceDMSend(input.workspaceId);
  if (!usage.allowed) {
    await note(input, "Boas-vindas · limite de uso do workspace atingido.", "WARNING");
    return null;
  }
  try {
    await send(token);
    return new Date();
  } catch (error) {
    // A transport failure may occur after Meta accepted the message. The
    // application keeps the claim and the usage reservation in that case.
    if (error instanceof MetaApiError) {
      await releaseWorkspaceDMReservation(input.workspaceId, usage.periodStart);
    }
    if (isTokenDead(error)) {
      await markTokenInvalid(input.accountId, "Credencial recusada ao enviar boas-vindas.");
    }
    await note(input, error instanceof MetaApiError
      ? "Boas-vindas · envio recusado pela Meta (" + error.code + ")."
      : "Boas-vindas · entrega sem confirmação. Confira no Direct.", "ERROR");
    return null;
  }
}

export async function sendWelcomeMenu(input: Interaction & { messageId: string }) {
  const account = await welcomeAccount(input);
  if (!account) return;
  const claim = await prisma.contact.updateMany({
    where: {
      id: input.contactId, workspaceId: input.workspaceId, instagramAccountId: input.accountId,
      firstDirectMessageId: input.messageId, welcomeChoices: { equals: Prisma.DbNull },
      lastAutomationSentAt: null, optedOut: false, crmPaused: false,
    },
    data: { welcomeChoices: account.flow.choices },
  });
  if (!claim.count) return;

  const result = await deliver(input, account.accessToken, (token) => sendDirectMessageWithChoices(
    token, account.instagramId, input.senderId, account.flow.message,
    account.flow.choices.map(({ label }, index) => ({ title: label, payload: WELCOME_REPLY_PREFIX + index })),
  ));
  if (!result) return;
  await prisma.contact.update({
    where: { id: input.contactId },
    data: { welcomeSentAt: result, lastAutomationSentAt: result, automationSentCount: { increment: 1 } },
  });
}

export async function answerWelcomeChoice(input: Interaction & { payload: string }) {
  const index = welcomeReplyIndex(input.payload);
  if (index === null) return;
  const account = await welcomeAccount(input);
  if (!account) return;
  const contact = await prisma.contact.findUnique({
    where: { id: input.contactId },
    select: { welcomeChoices: true },
  });
  const choice = welcomeChoicesSchema.safeParse(contact?.welcomeChoices).data?.[index];
  if (!choice) return;
  const selected = await prisma.$transaction(async (tx) => {
    const change = await tx.contact.updateMany({
      where: {
        id: input.contactId, workspaceId: input.workspaceId, instagramAccountId: input.accountId,
        optedOut: false, crmPaused: false, welcomeSelectedAt: null,
        welcomeSentAt: { lte: input.inboundAt },
      },
      data: { welcomeSelectedAt: input.inboundAt, welcomeSelection: choice.label },
    });
    if (change.count && choice.tag) {
      await tx.contact.updateMany({
        where: { id: input.contactId, NOT: { tags: { has: choice.tag } } },
        data: { tags: { push: choice.tag } },
      });
    }
    return change.count;
  });
  if (!selected) return;
  const result = await deliver(input, account.accessToken, (token) =>
    sendDirectMessage(token, account.instagramId, input.senderId, choice.response)
  );
  if (result) {
    await prisma.contact.update({
      where: { id: input.contactId },
      data: { lastAutomationSentAt: result, automationSentCount: { increment: 1 } },
    });
  }
}
