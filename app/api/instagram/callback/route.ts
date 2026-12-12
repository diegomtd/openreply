import { NextRequest, NextResponse } from "next/server";
import { withProfileSlot } from "@/lib/billing/profile-limit";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
import { canConnectInstagramAccount } from "@/lib/instagram-accounts";
import { getLongLivedToken, getUserInfo, subscribeInstagramAccountToWebhooks } from "@/lib/meta/client";
import {
  encryptToken,
  exchangeCodeForToken,
  verifyOAuthState,
} from "@/lib/meta/oauth";
import { canManageWorkspace } from "@/lib/workspace-access";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");
  const state = verifyOAuthState(request.nextUrl.searchParams.get("state"));
  const baseUrl = getBaseUrl();

  if (error) {
    return NextResponse.redirect(`${baseUrl}/settings?instagram=denied`);
  }

  if (!code || !state) {
    return NextResponse.redirect(`${baseUrl}/settings?instagram=invalid`);
  }

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(`${baseUrl}/login`);
  }

  const membership = await prisma.workspaceMember.findFirst({
    where: {
      workspaceId: state.workspaceId,
      userId: session.user.id,
    },
  });

  if (!membership || !canManageWorkspace(membership.role)) {
    return NextResponse.redirect(`${baseUrl}/settings?instagram=forbidden`);
  }

  try {
    const redirectUri = `${baseUrl}/api/instagram/callback`;
    const { accessToken: shortLivedToken } = await exchangeCodeForToken(
      code,
      redirectUri
    );
    const { accessToken: longLivedToken, expiresIn } =
      await getLongLivedToken(shortLivedToken);
    const userInfo = await getUserInfo(longLivedToken);
    // Webhooks and the messaging API key off the professional account ID
    // (user_id), not the app-scoped `id`. Store user_id so comment webhooks
    // can be matched back to this account. Fall back to id if user_id is
    // ever absent.
    const instagramId = userInfo.user_id ?? userInfo.id;
    const connection = await canConnectInstagramAccount({
      workspaceId: state.workspaceId,
      instagramId,
    });

    if (!connection.allowed) {
      return NextResponse.redirect(
        `${baseUrl}/settings?instagram=already_connected`
      );
    }

    const encryptedToken = encryptToken(longLivedToken);
    const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);

    const data = {
      username: userInfo.username, name: userInfo.name, accessToken: encryptedToken,
      tokenExpiresAt, webhookSubscribed: false, tokenInvalidAt: null, tokenInvalidReason: null,
    };
    const allowed = await withProfileSlot(state.workspaceId, instagramId, async (tx) => {
      await tx.instagramAccount.createMany({
        data: [{ ...data, workspaceId: state.workspaceId, instagramId }],
        skipDuplicates: true,
      });
    });
    if (!allowed) return NextResponse.redirect(baseUrl + "/settings?instagram=profile_limit");
    const updated = await prisma.instagramAccount.updateMany({
      where: { instagramId, workspaceId: state.workspaceId, accessToken: { not: "" } },
      data,
    });
    if (!updated.count) return NextResponse.redirect(baseUrl + "/settings?instagram=already_connected");

    let webhookSubscribed = false;
    try {
      const subscription = await subscribeInstagramAccountToWebhooks(
        instagramId,
        longLivedToken
      );
      webhookSubscribed = Boolean(subscription.success);
    } catch (subscriptionError) {
      console.warn("[Instagram Callback] Falha ao assinar webhook", subscriptionError instanceof Error ? subscriptionError.name : "Error");
    }

    if (webhookSubscribed) {
      await prisma.instagramAccount.updateMany({
        where: { instagramId, workspaceId: state.workspaceId, accessToken: encryptedToken },
        data: { webhookSubscribed: true },
      });
    }

    // Volta para Configurações, não para o Início: é onde a lista de contas
    // conectadas vive, e onde a pessoa vai olhar pra conferir que funcionou.
    // O Início nunca recebeu esse parâmetro — a conexão acontecia de verdade
    // e a tela só voltava sem dizer nada, parecendo que não tinha feito nada.
    return NextResponse.redirect(`${baseUrl}/settings?instagram=connected`);
  } catch (err) {
    const message = err instanceof Error ? err.name : "Unknown error";
    console.error("[Instagram Callback] Error:", message);
    // The message is the only diagnostic a self-hoster gets for a failed
    // connect, so persist it alongside the other operational events rather
    // than leaving it in server logs they may not be able to reach.
    await prisma.operationalEvent
      .create({
        data: {
          source: "SYSTEM",
          level: "ERROR",
          workspaceId: state.workspaceId,
          message: "Instagram connection failed",
          payload: { reason: message },
        },
      })
      .catch(() => {});

    return NextResponse.redirect(
      `${baseUrl}/settings?instagram=failed&reason=${encodeURIComponent(
        message.slice(0, 200)
      )}`
    );
  }
}
