"use server";

import { z } from "zod";
import { pilotPlanIds, type PilotPlan } from "@/lib/billing/plans";
import { prisma } from "@/lib/db/client";
import { createHash } from "node:crypto";
import { getRedisConnection } from "@/lib/queue/client";

const application = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  requestedPlan: z.enum(pilotPlanIds),
  instagramUsername: z.string().trim().transform((value) => value.replace(/^@/, "").toLowerCase())
    .pipe(z.string().regex(/^(?!.*\.\.)[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/)),
});

export type PilotFormState =
  | { status: "received" }
  | { status: "invalid" | "unavailable"; email: string; instagramUsername: string; requestedPlan?: PilotPlan }
  | null;

export async function submitPilotApplication(
  _previous: PilotFormState,
  formData: FormData,
): Promise<PilotFormState> {
  const email = formData.get("email");
  const instagramUsername = formData.get("instagramUsername");
  const plan = application.shape.requestedPlan.safeParse(formData.get("requestedPlan"));
  const requestedPlan = plan.success ? plan.data : undefined;
  const parsed = application.safeParse({ email, instagramUsername, requestedPlan });
  const values = {
    email: typeof email === "string" ? email.slice(0, 254) : "",
    instagramUsername: typeof instagramUsername === "string" ? instagramUsername.slice(0, 31) : "",
    requestedPlan,
  };

  if (!parsed.success) return { status: "invalid", ...values };

  try {
    const { email, instagramUsername, requestedPlan } = parsed.data;
    const key = "anzol:pilot:" + createHash("sha256").update(email).digest("hex");
    const redis = getRedisConnection();
    const result = await redis.multi().incr(key).expire(key, 600).exec();
    if (!result || result.some(([err]) => err) || Number(result[0][1]) > 6) return { status: "unavailable", ...values };
    await prisma.$transaction([
      prisma.pilotApplication.createMany({ data: parsed.data, skipDuplicates: true }),
      prisma.pilotApplication.updateMany({ where: { email, instagramUsername, approvedAt: null }, data: { requestedPlan } }),
    ]);
    return { status: "received" };
  } catch {
    console.error("Falha ao registrar inscrição no piloto.");
    return { status: "unavailable", ...values };
  }
}
