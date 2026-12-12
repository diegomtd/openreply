import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { accessOrigin, issuePasswordLink, redeemPasswordLink } from "@/lib/auth/activation";
import { verifyPassword } from "@/lib/auth/password";

const fixture = vi.hoisted(() => {
  const tx = {
    user: { findUnique: vi.fn(), updateMany: vi.fn() },
    passwordLink: { upsert: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
    pilotApplication: { updateMany: vi.fn() },
    verificationToken: { deleteMany: vi.fn() },
  };
  return { tx, send: vi.fn(), reserve: vi.fn() };
});
vi.mock("@/lib/db/client", () => ({
  prisma: { ...fixture.tx, $transaction: (fn: (tx: typeof fixture.tx) => unknown) => fn(fixture.tx) },
}));
vi.mock("@/lib/email/send", () => ({ sendEmail: fixture.send }));
vi.mock("@/lib/queue/client", () => ({ getRedisConnection: () => ({ set: fixture.reserve }) }));
vi.mock("@/lib/auth/login-rate-limit", () => ({ clearLoginAttempts: async () => {} }));

const email = "teste@anzol.invalid";
const pass = "senha-de-teste";
const user = { id: "a", authVersion: 7, suspendedAt: null, passwordHash: null };
const { tx, reserve, send } = fixture;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "https://anzol.invalid");
  vi.stubEnv("EMAIL_FROM", email);
  vi.stubEnv("RESEND_API_KEY", "test-only");
  tx.user.findUnique.mockResolvedValue(user);
  reserve.mockResolvedValue("OK");
  send.mockResolvedValue({ sent: true });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("Convite e recuperação de senha", () => {
  it("exige origem HTTPS e respeita a espera entre pedidos", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://anzol.invalid");
    expect(accessOrigin()).toBeNull();
    expect(await issuePasswordLink(email)).toBe("unavailable");
    vi.stubEnv("NEXTAUTH_URL", "https://anzol.invalid");
    reserve.mockResolvedValue(null);
    expect(await issuePasswordLink(email)).toBe("limited");
    expect(send).not.toHaveBeenCalled();
  });
  it("ignora conta suspensa e descarta o link se o provedor recusar", async () => {
    tx.user.findUnique.mockResolvedValueOnce({ ...user, suspendedAt: new Date() });
    expect(await issuePasswordLink(email)).toBe("unavailable");
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue({ sent: false });
    expect(await issuePasswordLink(email)).toBe("unavailable");
    expect(tx.passwordLink.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.pilotApplication.updateMany).not.toHaveBeenCalled();
  });
  it("armazena apenas o resumo, aceita uma única troca concorrente e revoga sessões", async () => {
    expect(await issuePasswordLink(email)).toBe("sent");
    const token = send.mock.calls[0][0].text.match(/token=([a-f0-9]{64})/)[1];
    const record = tx.passwordLink.upsert.mock.calls[0][0].create;
    expect(record.digest).toBe(createHash("sha256").update(token).digest("hex"));
    tx.passwordLink.findUnique.mockResolvedValue({ ...record, user: { email } });
    tx.passwordLink.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    tx.user.updateMany.mockResolvedValue({ count: 1 });
    const results = await Promise.all([redeemPasswordLink(token, pass), redeemPasswordLink(token, pass)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(tx.user.updateMany).toHaveBeenCalledTimes(1);
    const update = tx.user.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: "a", authVersion: 7, suspendedAt: null });
    expect(update.data.authVersion).toEqual({ increment: 1 });
    expect(await verifyPassword(pass, update.data.passwordHash)).toBe(true);
    expect(tx.verificationToken.deleteMany).toHaveBeenCalledTimes(1);
  });
  it("recusa links vencidos e senha curta", async () => {
    tx.passwordLink.findUnique.mockResolvedValue({ expiresAt: new Date(0) });
    expect(await redeemPasswordLink("b".repeat(64), pass)).toBe(false);
    expect(await redeemPasswordLink("a".repeat(64), "curta")).toBe(false);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });
});
