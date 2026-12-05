import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  followUps: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  send: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({ prisma: { crmFollowUp: mock.followUps } }));
vi.mock("@/lib/meta/client", () => ({
  MetaApiError: class extends Error {},
  sendDirectMessage: mock.send,
}));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "test-token" }));
vi.mock("@/lib/meta/account-health", () => ({ isTokenDead: () => false, markTokenInvalid: vi.fn() }));

import { processCrmFollowUps } from "@/lib/crm/dispatch";

describe("envio agendado do CRM", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.followUps.findMany.mockResolvedValue([{ id: "retorno" }]);
    mock.followUps.updateMany.mockResolvedValue({ count: 1 });
    const lastInboundAt = new Date(Date.now() - 1000);
    mock.followUps.findUnique.mockResolvedValue({
      id: "retorno", status: "SENDING", stage: "NEW", automatic: true, message: "Seu catálogo",
      inboundAt: lastInboundAt,
      contact: {
        igsid: "cliente", workspaceId: "w", crmStage: "NEW", crmPaused: false, optedOut: false,
        lastInboundAt, lastInboundMessageAt: lastInboundAt,
        instagramAccount: { workspaceId: "w", accessToken: "enc", instagramId: "ig", tokenInvalidAt: null },
      },
    });
  });

  it("só o worker que obtém o registro de envio pode chamar a Meta", async () => {
    mock.followUps.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    await processCrmFollowUps();
    expect(mock.send).not.toHaveBeenCalled();
  });

  it("registra o identificador quando a Meta confirma", async () => {
    mock.send.mockResolvedValue({ message_id: "mid" });
    await processCrmFollowUps();
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(mock.followUps.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "SENT", metaMessageId: "mid" }),
    }));
  });

  it("trata a resposta de rede ambígua como revisão, sem reenvio", async () => {
    mock.send.mockRejectedValue(new Error("timed out"));
    await processCrmFollowUps();
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(mock.followUps.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "REVIEW" }),
    }));
  });
});
