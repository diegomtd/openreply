import { MESSAGING_WINDOW_HOURS } from "@/lib/broadcast/window";

/**
 * Decide se um passo da sequência (o follow-up depois do link) sai agora.
 *
 * Regras da Meta que isto respeita (conferidas em 04/11/2026 na documentação
 * de Instagram Messaging):
 * - Só dá para mandar mensagem dentro de 24h da última interação da pessoa.
 *   Use apenas o instante registrado da interação da pessoa (`lastInboundAt`);
 *   iniciar uma cadeia ou enviar um link não comprova abertura de janela.
 * - Fora da janela não existe envio automatizado legal no Instagram (a tag
 *   HUMAN_AGENT é só para humano). Então janela fechada encerra a cadeia sem
 *   nem chamar a API.
 * - O app precisa ter caminho para atendimento humano. Com `stopOnReply`, a
 *   pessoa respondeu → o robô sai da conversa.
 *
 * Função pura, sem banco: o worker busca os dados e aplica o resultado.
 */

export type StepCondition = "ALWAYS" | "NOT_CLICKED" | "CLICKED";

export interface StepDecisionInput {
  condition: StepCondition;
  /** A pessoa clicou em algum link desta automação. */
  clicked: boolean;
  stopOnReply: boolean;
  /** Quando a cadeia começou (o link saiu). Nulo em jobs antigos. */
  chainStartedAt: Date | null;
  /** Última mensagem da pessoa para a conta. */
  lastInboundAt: Date | null;
  now?: Date;
}

export type StepDecision =
  /** Manda este passo e agenda o próximo. */
  | { action: "send" }
  /** Pula este passo (condição não bate), mas a cadeia continua. */
  | { action: "skip"; reason: "condition" }
  /** Encerra a cadeia: nada depois disto sai. */
  | { action: "stop"; reason: "window_closed" | "replied" };

const MS_PER_HOUR = 60 * 60 * 1000;

export function decideSequenceStep(input: StepDecisionInput): StepDecision {
  const now = input.now ?? new Date();
  const started = input.chainStartedAt?.getTime() ?? null;
  const inbound = input.lastInboundAt?.getTime() ?? null;

  // A pessoa escreveu depois que o link saiu: conversa de verdade, sai o robô.
  if (input.stopOnReply && started !== null && inbound !== null && inbound > started) {
    return { action: "stop", reason: "replied" };
  }

  // O horário de início é um envio do negócio, não prova de interação.
  // Sem interação registrada, ou com data inválida/futura, a sequência para.
  const nowMs = now.getTime();
  if (
    inbound === null ||
    !Number.isFinite(inbound) ||
    !Number.isFinite(nowMs) ||
    inbound > nowMs ||
    nowMs >= inbound + MESSAGING_WINDOW_HOURS * MS_PER_HOUR
  ) {
    return { action: "stop", reason: "window_closed" };
  }

  if (input.condition === "NOT_CLICKED" && input.clicked) {
    return { action: "skip", reason: "condition" };
  }
  if (input.condition === "CLICKED" && !input.clicked) {
    return { action: "skip", reason: "condition" };
  }
  return { action: "send" };
}
