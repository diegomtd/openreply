"use server";

import { z } from "zod";
import { prisma } from "@/lib/db/client";

const application = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  instagramUsername: z.string().trim().transform((value) => value.replace(/^@/, "").toLowerCase())
    .pipe(z.string().regex(/^(?!.*\.\.)[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/)),
});

export type PilotFormState =
  | { status: "received" }
  | { status: "invalid" | "unavailable"; email: string; instagramUsername: string }
  | null;

export async function submitPilotApplication(
  _previous: PilotFormState,
  formData: FormData,
): Promise<PilotFormState> {
  const email = formData.get("email");
  const instagramUsername = formData.get("instagramUsername");
  const parsed = application.safeParse({ email, instagramUsername });
  const values = {
    email: typeof email === "string" ? email.slice(0, 254) : "",
    instagramUsername: typeof instagramUsername === "string" ? instagramUsername.slice(0, 31) : "",
  };

  if (!parsed.success) return { status: "invalid", ...values };

  try {
    await prisma.pilotApplication.createMany({ data: parsed.data, skipDuplicates: true });
    return { status: "received" };
  } catch {
    console.error("Falha ao registrar inscrição no piloto.");
    return { status: "unavailable", ...values };
  }
}
