import { prisma } from "@/lib/db/client";
import { isOptOutMessage } from "@/lib/contacts/state";
import { getInboundMessageTime } from "@/lib/crm/policy";
import type { EasyInstagramEntry } from "./relay";

export async function saveEasyInstagramEvents(
  account: { id: string; workspaceId: string; instagramId: string; workspace: { optOutKeywords: string[] } },
  entry: EasyInstagramEntry,
  now: Date
) {
  if (entry.id !== account.instagramId) return;
  for (const event of entry.messaging ?? []) {
    const message = event.message;
    const fromMe = event.sender.id === account.instagramId;
    const peer = fromMe ? event.recipient.id : event.sender.id;
    if (!message || peer === account.instagramId || message.is_unsupported ||
        (!fromMe && event.recipient.id !== account.instagramId) || (message.is_echo && !fromMe)) continue;
    if (message.is_deleted) {
      await prisma.easyInstagramMessage.updateMany({
        where: { instagramAccountId: account.id, metaId: message.mid, contact: { igsid: peer } },
        data: { deletedAt: now, text: null },
      });
      continue;
    }

    const verifiedAt = getInboundMessageTime(event.timestamp, now);
    const isStoryMention = message.attachments?.some(({ type }) => type === "story_mention");
    const inbound = !fromMe && !isStoryMention ? verifiedAt : null;
    const ref = message.referral?.ref?.trim().slice(0, 200) || null;
    const ad = message.referral?.ad_id ?? null;
    const text = message.text || (message.attachments?.length ? "Anexo do Instagram" : null);

    await prisma.$transaction(async (tx) => {
      const contact = await tx.contact.upsert({
        where: { instagramAccountId_igsid: { instagramAccountId: account.id, igsid: peer } },
        create: { workspaceId: account.workspaceId, instagramAccountId: account.id, igsid: peer },
        update: {},
        select: { id: true },
      });
      const stored = await tx.easyInstagramMessage.createMany({
        data: [{ instagramAccountId: account.id, contactId: contact.id, metaId: message.mid, text, fromMe, sentAt: verifiedAt ?? now }],
        skipDuplicates: true,
      });
      if (!stored.count) return;
      if (inbound) {
        await tx.contact.updateMany({
          where: { id: contact.id, OR: [{ lastInboundMessageAt: null }, { lastInboundMessageAt: { lt: inbound } }] },
          data: { lastInboundAt: inbound, lastInboundMessageAt: inbound },
        });
      }
      if (!fromMe && message.text && isOptOutMessage(message.text, account.workspace.optOutKeywords)) {
        await tx.contact.update({
          where: { id: contact.id },
          data: { optedOut: true, optedOutAt: inbound ?? now, optedOutReason: "Solicitação pelo Direct" },
        });
      }
      if (!fromMe && (ref || ad)) {
        await tx.contact.updateMany({
          where: { id: contact.id, inboundRef: null, inboundAdId: null },
          data: { inboundRef: ref, inboundAdId: ad },
        });
      }
    });
  }

  for (const change of entry.changes ?? []) {
    const value = change.value;
    const from = value.from;
    const post = value.media?.id ?? value.media_id;
    if (change.field !== "comments" || !from || !post || from.id === account.instagramId) continue;
    await prisma.contact.upsert({
      where: { instagramAccountId_igsid: { instagramAccountId: account.id, igsid: from.id } },
      create: {
        workspaceId: account.workspaceId, instagramAccountId: account.id,
        igsid: from.id, username: from.username, sourceMediaId: post,
      },
      update: {},
      select: { id: true },
    });
  }
}

const visible = { deletedAt: null };

export async function listEasyInstagramConversations(account: { id: string; workspaceId: string; instagramId: string; username: string }) {
  const threads = await prisma.easyInstagramMessage.groupBy({
    by: ["contactId"],
    where: { ...visible, instagramAccountId: account.id },
    _max: { sentAt: true }, orderBy: { _max: { sentAt: "desc" } }, take: 50,
  });
  const contacts = await prisma.contact.findMany({
    where: { workspaceId: account.workspaceId, instagramAccountId: account.id, id: { in: threads.map(({ contactId }) => contactId) } },
    select: {
      id: true, igsid: true, username: true,
      easyMessages: {
        where: visible, orderBy: [{ sentAt: "desc" }, { metaId: "desc" }], take: 1,
        select: { text: true, fromMe: true, sentAt: true },
      },
    },
  });
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  return threads.flatMap(({ contactId, _max }) => {
    const contact = byId.get(contactId);
    if (!contact) return [];
    const last = contact.easyMessages[0];
    return [{
      id: contact.id,
      contact: { id: contact.igsid, username: contact.username },
      updatedTime: _max.sentAt?.toISOString() ?? null,
      lastMessage: last ? { text: last.text ?? "", fromMe: last.fromMe, createdTime: last.sentAt.toISOString() } : null,
    }];
  });
}

export async function readEasyInstagramThread(
  account: { id: string; workspaceId: string; username: string }, contactId: string
) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, workspaceId: account.workspaceId, instagramAccountId: account.id },
    select: {
      username: true,
      easyMessages: {
        where: visible, orderBy: [{ sentAt: "desc" }, { metaId: "desc" }], take: 30,
        select: { metaId: true, text: true, fromMe: true, sentAt: true },
      },
    },
  });
  if (!contact) return null;
  return contact.easyMessages.reverse().map((message) => ({
    id: message.metaId, text: message.text ?? "", fromMe: message.fromMe,
    fromUsername: message.fromMe ? account.username : contact.username,
    createdTime: message.sentAt.toISOString(),
  }));
}
