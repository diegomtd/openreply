import { windowState } from "../broadcast/window";

export const CRM_STAGES = ["NEW", "CONVERSATION", "QUALIFIED", "PROPOSAL", "WON", "LOST"] as const;
export type CrmStage = (typeof CRM_STAGES)[number];

export const CRM_LABELS: Record<CrmStage, string> = {
  NEW: "Novos",
  CONVERSATION: "Em conversa",
  QUALIFIED: "Qualificados",
  PROPOSAL: "Proposta",
  WON: "Ganhos",
  LOST: "Perdidos",
};

export const CRM_OPEN_FOLLOW_UP = ["SCHEDULED", "SENDING", "TASK", "REVIEW"] as const;

export const CRM_BOARD_FILTERS = [
  { id: "overdue", label: "Retornos vencidos" },
  { id: "review", label: "Envios em revisão" },
  { id: "unassigned", label: "Sem responsável" },
] as const;
export type CrmBoardFilter = (typeof CRM_BOARD_FILTERS)[number]["id"];

type ContactState = {
  crmStage: CrmStage | null;
  crmPaused: boolean;
  optedOut: boolean;
  lastInboundAt: Date | null;
  lastInboundMessageAt: Date | null;
};

export function isClosedStage(stage: CrmStage | null) {
  return stage === "WON" || stage === "LOST";
}

/** Strict CRM window based on the Meta event time, not worker processing time. */
export function crmWindow(at: Date | null, now: Date) {
  return windowState(
    at && Number.isFinite(at.getTime()) && at.getTime() <= now.getTime() ? at : null,
    now,
  );
}

export function crmFollowUpDecision(input: {
  automatic: boolean;
  message: string | null;
  inboundAt: Date | null;
  stage: CrmStage | null;
  contact: ContactState;
  accountReady: boolean;
  now: Date;
}): { status: "SENDING" } | { status: "TASK" | "CANCELLED"; reason: string } {
  const { contact } = input;
  if (isClosedStage(contact.crmStage) || input.stage !== contact.crmStage) {
    return { status: "CANCELLED", reason: "A etapa do lead mudou." };
  }
  if (!input.automatic) return { status: "TASK", reason: "Acompanhar o lead." };
  if (contact.optedOut || contact.crmPaused) {
    return { status: "CANCELLED", reason: "Automação pausada para este contato." };
  }
  if (contact.lastInboundAt?.getTime() !== input.inboundAt?.getTime()) {
    return { status: "CANCELLED", reason: "O contato interagiu depois do agendamento." };
  }
  if (!input.accountReady || !input.message?.trim()) {
    return { status: "TASK", reason: "Confira a conexão e a mensagem antes de retornar." };
  }
  if (!crmWindow(contact.lastInboundMessageAt, input.now).open) {
    return { status: "TASK", reason: "A janela do Instagram fechou. Aguarde nova interação." };
  }
  return { status: "SENDING" };
}

/** The webhook carries a millisecond timestamp. Older jobs omit it. */
export function getInboundMessageTime(value: number | undefined, now: Date) {
  if (value === undefined || !Number.isSafeInteger(value) || value <= 0 || value > now.getTime()) return null;
  return new Date(value);
}
