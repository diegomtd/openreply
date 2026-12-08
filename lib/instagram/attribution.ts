import { getOrCreateContact } from "@/lib/contacts/state";
import { prisma } from "@/lib/db/client";
import type { WebhookReferral } from "@/lib/meta/webhook";

export async function recordInstagramReferrals(events: WebhookReferral[]) {
  if (!events.length) return;
  const accounts = await prisma.instagramAccount.findMany({
    where: { instagramId: { in: [...new Set(events.map((event) => event.instagramAccountId))] } },
    select: { id: true, instagramId: true, workspaceId: true },
  });
  const byInstagramId = new Map(accounts.map((account) => [account.instagramId, account]));
  for (const event of events) {
    const account = byInstagramId.get(event.instagramAccountId);
    if (!account) continue;
    const contact = await getOrCreateContact({
      workspaceId: account.workspaceId,
      instagramAccountId: account.id,
      igsid: event.senderId,
    });
    await prisma.contact.updateMany({
      where: { id: contact.id, inboundRef: null, inboundAdId: null },
      data: { inboundRef: event.ref, inboundAdId: event.adId },
    });
  }
}
