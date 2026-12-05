import { describe, expect, it } from "vitest";
import { crmFollowUpDecision, getInboundMessageTime } from "@/lib/crm/policy";

const now = new Date("2026-12-05T18:00:00.000Z");
const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const base: Parameters<typeof crmFollowUpDecision>[0] = {
  automatic: true,
  message: "Você quer receber o catálogo?",
  stage: "QUALIFIED",
  inboundAt: at(2),
  accountReady: true,
  now,
  contact: {
    crmStage: "QUALIFIED", crmPaused: false, optedOut: false,
    lastInboundAt: at(2), lastInboundMessageAt: at(2),
  },
};

describe("retorno do CRM", () => {
  it("só envia a mensagem quando existe interação datada dentro da janela", () => {
    expect(crmFollowUpDecision(base).status).toBe("SENDING");
    for (const lastInboundMessageAt of [null, at(24), at(26), at(-1)]) {
      expect(crmFollowUpDecision({ ...base, contact: { ...base.contact, lastInboundMessageAt } }).status).toBe("TASK");
    }
  });

  it("cancela depois de nova interação, etapa alterada, pausa ou opt-out", () => {
    for (const update of [
      { lastInboundAt: at(1) },
      { crmStage: "WON" as const },
      { crmStage: "PROPOSAL" as const },
      { crmPaused: true },
      { optedOut: true },
    ]) {
      expect(crmFollowUpDecision({ ...base, contact: { ...base.contact, ...update } }).status).toBe("CANCELLED");
    }
  });

  it("preserva tarefa humana e converte bloqueios de conexão do envio automático", () => {
    expect(crmFollowUpDecision({ ...base, accountReady: false }).status).toBe("TASK");
    expect(crmFollowUpDecision({ ...base, automatic: false, message: null }).status).toBe("TASK");
  });

  it("mantém o horário original do evento e rejeita timestamp futuro ou ausente", () => {
    expect(getInboundMessageTime(at(25).getTime(), now)).toEqual(at(25));
    expect(getInboundMessageTime(undefined, now)).toBeNull();
    expect(getInboundMessageTime(at(-1).getTime(), now)).toBeNull();
  });
});
