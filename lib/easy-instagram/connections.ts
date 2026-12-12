import { withProfileSlot } from "@/lib/billing/profile-limit";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { encryptToken } from "@/lib/meta/oauth";
import { workspaceFeatureEnabled } from "@/lib/platform/features";
import { auditPlatformAction } from "@/lib/platform/audit";
import {
  existingEasyKey, readEasyConnectSession, readEasyInstagramChannel,
  requestEasyConnectSession, setEasyInstagramWebhook,
} from "./client";

export function easyCallbackOrigin() {
  const value = process.env.NEXTAUTH_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

export async function canConnectEasyInstagram(workspaceId: string) {
  const explicit = process.env.ANZOL_EASY_WORKSPACES?.trim();
  return Boolean(easyCallbackOrigin() && existingEasyKey() &&
    (!explicit || explicit.split(",").map((id) => id.trim()).includes(workspaceId)) &&
    await workspaceFeatureEnabled("EASY_INSTAGRAM", workspaceId));
}

export async function createEasyOnboarding(workspaceId: string, userId: string, origin: string) {
  const externalRef = "anzol_" + randomUUID();
  const created = await requestEasyConnectSession(origin + "/api/instagram/easy/callback", externalRef);
  const now = new Date();
  await prisma.$transaction([
    prisma.easyInstagramConnectSession.deleteMany({ where: { workspaceId, expiresAt: { lt: now } } }),
    prisma.easyInstagramConnectSession.create({
      data: { id: created.id, userId, workspaceId, externalRef, expiresAt: new Date(created.expires_at) },
    }),
  ]);
  return created.url;
}

type EasyOnboardingResult = "connected" | "invalid_session" | "provider_pending" | "account_conflict" | "webhook_pending";

export async function completeEasyOnboarding(
  input: { sessionId: string; workspaceId: string; userId: string; origin: string }
): Promise<EasyOnboardingResult> {
  const pending = await prisma.easyInstagramConnectSession.findFirst({
    where: { id: input.sessionId, workspaceId: input.workspaceId, userId: input.userId, expiresAt: { gt: new Date() } },
  });
  if (!pending) return "invalid_session";

  const session = await readEasyConnectSession(pending.id);
  if (session.channel !== "instagram" || session.id !== pending.id || session.external_ref !== pending.externalRef) {
    return "invalid_session";
  }
  if (session.status !== "connected" || !session.channel_id) return "provider_pending";
  const channel = await readEasyInstagramChannel(session.channel_id);
  if (channel.id !== session.channel_id || channel.external_ref !== pending.externalRef) return "invalid_session";
  if (channel.status !== "connected" || !channel.token_ready) return "provider_pending";

  const existing = await prisma.instagramAccount.findUnique({
    where: { instagramId: channel.external_id },
    select: { workspaceId: true, easyConnection: { select: { id: true, signingSecret: true } } },
  });
  if (existing && (existing.workspaceId !== input.workspaceId || existing.easyConnection?.id !== channel.id)) {
    return "account_conflict";
  }

  if (!existing) {
    const allowed = await withProfileSlot(input.workspaceId, channel.external_id, async (tx) => {
      await tx.instagramAccount.create({
      data: {
        workspaceId: input.workspaceId, instagramId: channel.external_id,
        username: channel.username, accessToken: "",
        easyConnection: { create: { id: channel.id } },
      },
      select: { id: true },
      });
    }).catch((error: unknown) => {
      // Another callback can finish creating the same channel while this one runs.
      if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
      return true;
    });
    if (!allowed) return "account_conflict";
  }

  const stored = await prisma.easyInstagramChannel.findFirst({
    where: { id: channel.id, account: { workspaceId: input.workspaceId, instagramId: channel.external_id, accessToken: "" } },
    select: { signingSecret: true, accountId: true },
  });
  if (!stored) return "account_conflict";
  if (stored.signingSecret) return "connected";

  const address = input.origin + "/api/webhook/easycoexistence/" + channel.id;
  if (channel.webhook_url && channel.webhook_url !== address) return "webhook_pending";
  // Check the configured encryption key before requesting a secret from the provider.
  encryptToken("anzol");
  const claim = new Date();
  const registration = await prisma.easyInstagramChannel.updateMany({
    where: {
      id: channel.id, signingSecret: null,
      OR: [{ registeringAt: null }, { registeringAt: { lt: new Date(claim.getTime() - 30_000) } }],
    },
    data: { registeringAt: claim },
  });
  if (!registration.count) return "webhook_pending";
  try {
    const secret = await setEasyInstagramWebhook(channel.id, address);
    await prisma.$transaction(async (tx) => {
      await tx.easyInstagramChannel.update({
        where: { id: channel.id, registeringAt: claim },
        data: { signingSecret: encryptToken(secret), registeringAt: null },
      });
      await tx.instagramAccount.update({
        where: { id: stored.accountId, workspaceId: input.workspaceId },
        data: { webhookSubscribed: true },
      });
      await tx.easyInstagramConnectSession.update({ where: { id: pending.id }, data: { completedAt: new Date() } });
      await auditPlatformAction(tx, {
        actorUserId: input.userId, workspaceId: input.workspaceId,
        subjectId: stored.accountId, action: "instagram.easy.connected",
      });
    });
    return "connected";
  } catch {
    await prisma.easyInstagramChannel.updateMany({
      where: { id: channel.id, registeringAt: claim, signingSecret: null },
      data: { registeringAt: null },
    });
    return "webhook_pending";
  }
}
