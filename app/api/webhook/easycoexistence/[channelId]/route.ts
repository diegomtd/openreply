import { prisma } from "@/lib/db/client";
import { createHash } from "node:crypto";
import { decryptToken, encryptToken } from "@/lib/meta/oauth";
import { channelIdSchema } from "@/lib/easy-instagram/client";
import { easyRelayEnvelope, readEasyRelayBody, verifyEasyRelay } from "@/lib/easy-instagram/relay";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ channelId: string }> }) {
  const key = channelIdSchema.safeParse((await params).channelId);
  const signature = request.headers.get("x-ec-signature");
  if (!key.success || !signature) return new Response(null, { status: 401 });

  const channel = await prisma.easyInstagramChannel.findUnique({
    where: { id: key.data },
    select: {
      signingSecret: true,
      account: {
        select: { id: true, workspaceId: true, instagramId: true },
      },
    },
  });
  if (!channel?.signingSecret) return new Response(null, { status: 401 });

  const raw = await readEasyRelayBody(request);
  if (raw === null) return new Response(null, { status: 413 });
  const now = new Date();
  if (!verifyEasyRelay(raw, signature, decryptToken(channel.signingSecret), now.getTime())) {
    return new Response(null, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  const input = easyRelayEnvelope.safeParse(json);
  if (!input.success) return new Response(null, { status: 400 });
  if (input.data.account_id !== key.data || input.data.external_id !== channel.account.instagramId ||
      input.data.entry.id !== channel.account.instagramId) return new Response(null, { status: 403 });

  try {
    // Só confirmar depois do commit. Guardar apenas os campos validados.
    const payload = JSON.stringify(input.data);
    const id = createHash("sha256").update(payload).digest("hex");
    await prisma.$transaction([
      prisma.easyRelayJob.createMany({
        data: [{ id, channelId: key.data, encrypted: encryptToken(payload), createdAt: now }],
        skipDuplicates: true,
      }),
      prisma.easyInstagramChannel.updateMany({
        where: { id: key.data, OR: [{ lastEventAt: null }, { lastEventAt: { lt: now } }] },
        data: { lastEventAt: now },
      }),
    ]);
    return new Response(null, { status: 204 });
  } catch {
    await prisma.operationalEvent.create({
      data: { workspaceId: channel.account.workspaceId, source: "SYSTEM", level: "ERROR",
        message: "A EasyCoexistence enviou um evento que o Anzol não conseguiu registrar.",
        payload: { instagramAccountId: channel.account.id } },
    }).catch(() => {});
    return new Response(null, { status: 503 });
  }
}
