import { canOperateInbox } from "@/lib/workspace-permissions";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { listEasyInstagramConversations } from "@/lib/easy-instagram/inbox";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import {
  getConversations,
  sendDirectMessage,
  MetaApiError,
} from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import { prisma } from "@/lib/db/client";

export interface ConversationListItem {
  id: string;
  contact: { id: string; username: string | null };
  updatedTime: string | null;
  lastMessage: {
    text: string;
    fromMe: boolean;
    createdTime: string | null;
  } | null;
}

export interface ConversationsResponse {
  conversations: ConversationListItem[];
  account: { id: string; username: string; instagramId: string; sendSupported?: boolean };
}

// List the account's DM conversations for the inbox.
export async function GET(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  const account = await getWorkspaceInstagramAccount(
    workspaceId,
    request.nextUrl.searchParams.get("instagramAccountId"),
    true
  );
  if (!account) {
    return NextResponse.json(
      { success: false, error: "Instagram account not connected." },
      { status: 400 }
    );
  }

  if (!account.accessToken) {
    const data: ConversationsResponse = {
      conversations: await listEasyInstagramConversations(account),
      account: { id: account.id, username: account.username, instagramId: account.instagramId, sendSupported: false },
    };
    return NextResponse.json({ success: true, data });
  }

  try {
    const accessToken = decryptToken(account.accessToken);
    const raw = await getConversations(accessToken, account.instagramId);

    const conversations: ConversationListItem[] = raw.map((c) => {
      const participants = c.participants?.data ?? [];
      const contact =
        participants.find((p) => p.id !== account.instagramId) ??
        participants[0] ??
        null;
      const last = c.messages?.data?.[0] ?? null;

      return {
        id: c.id,
        contact: {
          id: contact?.id ?? "",
          username: contact?.username ?? null,
        },
        updatedTime: c.updated_time ?? null,
        lastMessage: last
          ? {
              text: last.message ?? "",
              fromMe: last.from?.id === account.instagramId,
              createdTime: last.created_time ?? null,
            }
          : null,
      };
    });

    const data: ConversationsResponse = {
      conversations,
      account: {
        id: account.id,
        username: account.username,
        instagramId: account.instagramId,
      },
    };
    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[Conversations] Error:", err);
    const message =
      err instanceof MetaApiError
        ? err.message
        : "Failed to load conversations";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// Send a direct message reply.
export async function POST(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  if (!canOperateInbox(context.role)) {
    return NextResponse.json({ success: false, error: "Seu papel permite consultar os contatos e conversas." }, { status: 403 });
  }
  const { workspaceId } = context;

  let body: { instagramAccountId?: string; recipientId?: string; text?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request body" },
      { status: 400 }
    );
  }

  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const recipientId = body?.recipientId;
  if (typeof recipientId !== "string" || !recipientId || !text) {
    return NextResponse.json(
      { success: false, error: "A recipient and message are required." },
      { status: 400 }
    );
  }

  const account = await getWorkspaceInstagramAccount(
    workspaceId,
    body.instagramAccountId ?? null,
    true
  );
  if (!account) {
    return NextResponse.json(
      { success: false, error: "Instagram account not connected." },
      { status: 400 }
    );
  }

  if (!account.accessToken) {
    return NextResponse.json({
      success: false, error: "O perfil EasyCoexistence recebe mensagens aqui. Para responder manualmente, abra o Instagram.",
    }, { status: 409 });
  }

  try {
    const accessToken = decryptToken(account.accessToken);
    const held = await prisma.$transaction(async (tx) => {
      const where = { workspaceId, instagramAccountId: account.id, igsid: recipientId };
      await tx.contact.updateMany({
        where: { ...where, crmFollowUps: { some: { automatic: true, status: { in: ["SCHEDULED", "SENDING"] } } } },
        data: { crmPaused: true },
      });
      const items = await tx.crmFollowUp.updateManyAndReturn({
        where: { status: "SCHEDULED", automatic: true, contact: where },
        data: { status: "REVIEW", reason: "Confira se a resposta manual chegou antes de retomar o contato." },
        select: { id: true },
      });
      const sending = await tx.crmFollowUp.count({ where: { status: "SENDING", automatic: true, contact: where } });
      return { items, sending };
    });
    if (held.sending) return NextResponse.json({
      success: false, error: "Há um retorno em envio. Confira a conversa antes de responder.",
    }, { status: 409 });

    const result = await sendDirectMessage(
      accessToken,
      account.instagramId,
      recipientId,
      text,
      AbortSignal.timeout(12_000),
    );
    if (held.items.length) {
      await prisma.crmFollowUp.updateMany({
        where: { id: { in: held.items.map(item => item.id) }, status: "REVIEW" },
        data: { status: "CANCELLED", reason: "A equipe respondeu no Direct." },
      }).catch(() => { console.error("[CRM] Revisar retornos após resposta manual."); });
    }
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[Conversations] Send error:", err);
    // Surface Meta's own message — the common case is the 24-hour messaging
    // window having closed, which the user needs to see explicitly.
    const message =
      err instanceof MetaApiError ? err.message : "Failed to send message";
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
