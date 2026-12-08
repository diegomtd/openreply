import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { getActivePlatformOffer } from "@/lib/platform/offers";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return new Response(null, { status: 401, headers: noStore });
  return Response.json(await getActivePlatformOffer(context.workspaceId, context.userId), { headers: noStore });
}

const activity = z.strictObject({
  offerId: z.string().min(1).max(150),
  event: z.enum(["view", "click"]),
});

export async function POST(request: Request) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return new Response(null, { status: 401, headers: noStore });
  const input = activity.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400, headers: noStore });

  const offer = await getActivePlatformOffer(context.workspaceId, context.userId);
  if (offer?.id !== input.data.offerId) {
    return new Response(null, { status: 404, headers: noStore });
  }
  const now = new Date();
  const click = input.data.event === "click" && Boolean(offer.href);
  await prisma.$transaction(async (tx) => {
    await tx.platformOfferActivity.createMany({
      data: [{ offerId: offer.id, userId: context.userId, clickedAt: click ? now : null }],
      skipDuplicates: true,
    });
    if (click) {
      await tx.platformOfferActivity.updateMany({
        where: { offerId: offer.id, userId: context.userId, clickedAt: null },
        data: { clickedAt: now },
      });
    }
  });
  return new Response(null, { status: 204, headers: noStore });
}
