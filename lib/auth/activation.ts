import { randomBytes, createHash } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { sendEmail } from "@/lib/email/send";
import { getRedisConnection } from "@/lib/queue/client";
import { checkPasswordStrength, hashPassword } from "./password";
import { clearLoginAttempts } from "./login-rate-limit";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function accessOrigin() {
  try {
    const url = new URL(process.env.NEXTAUTH_URL ?? "");
    if (url.protocol !== "https:" || url.username || url.password ||
        !process.env.RESEND_API_KEY || process.env.RESEND_API_KEY === "missing-resend-api-key" ||
        !process.env.EMAIL_FROM || process.env.EMAIL_FROM.includes("@example.com")) return null;
    return url.origin;
  } catch { return null; }
}

export async function reserveMail(email: string, purpose: "password" | "magic" | "pilot") {
  return (await getRedisConnection().set("anzol:mail:" + purpose + ":" + digest(email), "1", "EX", purpose === "pilot" ? 5 : 60, "NX")) === "OK";
}

export async function issuePasswordLink(email: string) {
  const origin = accessOrigin();
  if (!origin) return "unavailable";
  if (!await reserveMail(email, "password")) return "limited";
  const user = await prisma.user.findUnique({
    where: { email }, select: { id: true, suspendedAt: true, authVersion: true, passwordHash: true },
  });
  if (!user || user.suspendedAt) return "unavailable";
  const raw = randomBytes(32).toString("hex");
  const data = { digest: digest(raw), authVersion: user.authVersion, expiresAt: new Date(Date.now() + 30 * 60_000) };
  await prisma.passwordLink.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  const title = user.passwordHash ? "Redefina sua senha" : "Crie sua senha";
  const result = await sendEmail({
    to: email, subject: title + " do Anzol",
    text: [title + " pelo link abaixo. Ele vale por 30 minutos e funciona uma única vez.",
      origin + "/senha?token=" + raw,
      "Depois, entre com seu e-mail e senha para conectar o Instagram e criar sua primeira campanha.",
      "Se você não pediu esse acesso, ignore esta mensagem."].join("\n\n"),
  });
  if (!result.sent) {
    await prisma.passwordLink.deleteMany({ where: { userId: user.id, digest: data.digest } });
    return "unavailable";
  }
  await prisma.pilotApplication.updateMany({
    where: { userId: user.id, activatedAt: null }, data: { sentAt: new Date() },
  });
  return "sent";
}

export async function redeemPasswordLink(raw: string, password: string) {
  if (!/^[a-f0-9]{64}$/.test(raw) || password.length > 128 || !checkPasswordStrength(password).ok) return false;
  const key = digest(raw);
  const record = await prisma.passwordLink.findUnique({ where: { digest: key }, include: { user: { select: { email: true } } } });
  if (!record || record.expiresAt <= new Date()) return false;
  const passwordHash = await hashPassword(password);
  const success = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const claim = await tx.passwordLink.deleteMany({ where: { digest: key, expiresAt: { gt: now } } });
    if (!claim.count) return false;
    const updated = await tx.user.updateMany({
      where: { id: record.userId, authVersion: record.authVersion, suspendedAt: null },
      data: { passwordHash, emailVerified: now, authVersion: { increment: 1 } },
    });
    if (!updated.count) return false;
    await tx.pilotApplication.updateMany({ where: { userId: record.userId, activatedAt: null }, data: { activatedAt: now } });
    if (record.user.email) await tx.verificationToken.deleteMany({ where: { identifier: record.user.email } });
    return true;
  });
  if (success && record.user.email) await clearLoginAttempts(record.user.email).catch(() => {});
  return success;
}
