import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { getDMQueue } from "@/lib/queue/client";
import {
  parseCommentEvents,
  parseMessageEvents,
  parsePostbackEvents,
  parseReadEvents,
  parseReferralEvents,
  verifyWebhookSignature,
} from "@/lib/meta/webhook";
import { MESSAGE_JOB_NAME, POSTBACK_JOB_NAME } from "@/lib/queue/client";
import { markDmLogsRead } from "@/lib/contacts/read-receipts";
import { recordInstagramReferrals } from "@/lib/instagram/attribution";
import { Prisma } from "@/app/generated/prisma/client";

const OPENING_DM_READ_FALLBACK_DELAY_MS = 5 * 60 * 1000;

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.WEBHOOK_VERIFY_TOKEN) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json(
    { success: false, error: "Verification failed" },
    { status: 403 }
  );
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyWebhookSignature(rawBody, signature)) {
    // Record the attempt so a signature mismatch is visible rather than a
    // silent 401. This is the common symptom of FACEBOOK_APP_SECRET being
    // set to the wrong app's secret for the webhook's signing key.
    await prisma.operationalEvent
      .create({
        data: {
          source: "SYSTEM",
          level: "WARNING",
          message: "Webhook signature verification failed",
          payload: {
            hadSignatureHeader: Boolean(signature),
            bodyLength: rawBody.length,
            bodyPreview: rawBody.slice(0, 200),
          },
        },
      })
      .catch(() => {});
    return NextResponse.json(
      { success: false, error: "Invalid signature" },
      { status: 401 }
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON" },
      { status: 400 }
    );
  }

  const commentEvents = parseCommentEvents(
    payload as Parameters<typeof parseCommentEvents>[0]
  );
  const postbackEvents = parsePostbackEvents(
    payload as Parameters<typeof parsePostbackEvents>[0]
  );
  const messageEvents = parseMessageEvents(
    payload as Parameters<typeof parseMessageEvents>[0]
  );
  const readEvents = parseReadEvents(
    payload as Parameters<typeof parseReadEvents>[0]
  );

  const referralEvents = parseReferralEvents(payload as Parameters<typeof parseReferralEvents>[0]);

  // Every event in one delivery belongs to the same connected account, so the
  // workspace is resolved once here rather than per event. The event row is then
  // written once with its workspace already set — this used to be an insert
  // followed by an UPDATE for each event in the payload.
  const accountId =
    commentEvents[0]?.instagramAccountId ??
    messageEvents[0]?.instagramAccountId ??
    postbackEvents[0]?.instagramAccountId ??
    readEvents[0]?.instagramAccountId ??
    referralEvents[0]?.instagramAccountId ??
    null;
  const account = accountId
    ? await prisma.instagramAccount.findUnique({
        where: { instagramId: accountId },
        select: { workspaceId: true },
      })
    : null;

  const webhookEvent = await prisma.webhookEvent.create({
    data: {
      workspaceId: account?.workspaceId ?? null,
      object:
        typeof payload === "object" && payload && "object" in payload
          ? String(payload.object)
          : null,
      payload: payload as Prisma.InputJsonValue,
      status: "PENDING",
    },
  });

  try {
    await recordInstagramReferrals(referralEvents);
    const queue = getDMQueue();

    for (const event of commentEvents) {
      await queue.add(
        "process-comment",
        {
          instagramAccountId: event.instagramAccountId,
          commentId: event.commentId,
          commentText: event.commentText,
          commenterId: event.commenterId,
          commenterName: event.commenterName,
          mediaId: event.mediaId,
          ...(event.fromLive ? { fromLive: true } : {}),
          source: "WEBHOOK",
        },
        {
          jobId: `comment_${event.instagramAccountId}_${event.commentId}`,
          ...(event.fromLive ? { attempts: 1 } : {}),
        }
      );
    }

    // Button taps from opening DMs → deliver the reveal message.
    for (const event of postbackEvents) {
      await queue.add(
        POSTBACK_JOB_NAME,
        {
          instagramAccountId: event.instagramAccountId,
          userId: event.userId,
          payload: event.payload,
          mid: event.mid,
          sentAtMs: event.sentAtMs,
        },
        {
          // A new tap on the same message can recheck a follow. A replay of
          // the same webhook keeps the same job id.
          jobId: `postback_${event.instagramAccountId}_${event.userId}_${Buffer.from(
            JSON.stringify([event.mid ?? null, event.payload, event.sentAtMs ?? null])
          ).toString("base64url")}`,
        }
      );
    }

    // Inbound messages → keyword-triggered autoreply. Covers plain DMs, story
    // replies and story mentions; the event's `trigger` says which.
    for (const event of messageEvents) {
      await queue.add(
        MESSAGE_JOB_NAME,
        {
          instagramAccountId: event.instagramAccountId,
          messageId: event.messageId,
          messageText: event.messageText,
          senderId: event.senderId,
          trigger: event.trigger,
          ...(event.sentAtMs !== undefined ? { sentAtMs: event.sentAtMs } : {}),
          ...(event.storyId ? { storyId: event.storyId } : {}),
          ...(event.quickReply ? { quickReply: event.quickReply } : {}),
        },
        {
          // Message ids can contain characters BullMQ rejects in a job id (":"
          // in particular). base64url encodes into exactly the allowed alphabet
          // and stays injective — substituting invalid characters would let two
          // distinct mids collapse onto one job id, silently dropping a reply.
          jobId: `message_${event.instagramAccountId}_${Buffer.from(
            event.messageId
          ).toString("base64url")}`,
        }
      );
    }

    // If a user reads the opening DM and never taps the button, deliver the
    // same next-step DM after five minutes. The worker no-ops this delayed job
    // if a real button tap has already delivered the reveal.
    for (const event of readEvents) {
      // Fecha o funil: o watermark diz que tudo até aquele instante foi lido.
      // Best-effort — um recibo perdido só deixa a taxa de leitura menor que a
      // real, e nunca deve derrubar o processamento do webhook.
      await markDmLogsRead({
        instagramAccountId: event.instagramAccountId,
        igsid: event.userId,
        watermark: event.watermark,
      }).catch((error) => {
        console.error(
          "[Webhook] Falha ao marcar leitura:",
          error instanceof Error ? error.message : error
        );
      });

      const openingLogs = await prisma.dmLog.findMany({
        where: {
          commenterId: event.userId,
          status: "SENT",
          automation: {
            isActive: true,
            openingDmEnabled: true,
            instagramAccount: {
              instagramId: event.instagramAccountId,
            },
          },
        },
        select: {
          automation: {
            select: {
              id: true,
            },
          },
        },
      });

      const scheduledAutomationIds = new Set<string>();
      for (const log of openingLogs) {
        const automation = log.automation;
        if (scheduledAutomationIds.has(automation.id)) continue;
        scheduledAutomationIds.add(automation.id);

        await queue.add(
          POSTBACK_JOB_NAME,
          {
            instagramAccountId: event.instagramAccountId,
            userId: event.userId,
            payload: `reveal:${automation.id}`,
            fallback: true,
          },
          {
            delay: OPENING_DM_READ_FALLBACK_DELAY_MS,
            jobId: `read_fallback_${event.instagramAccountId}_${event.userId}_${automation.id}`,
          }
        );
      }
    }

    await prisma.webhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    await prisma.webhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        status: "FAILED",
        errorMessage: message,
        processedAt: new Date(),
      },
    });

    return NextResponse.json(
      { success: false, error: "Webhook processing failed" },
      { status: 500 }
    );
  }
}
