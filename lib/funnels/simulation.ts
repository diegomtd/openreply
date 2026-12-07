import { decideSequenceStep, type StepCondition } from "./sequence";

export const scenarioLabels = {
  clicked: "Seguidor clicou no link",
  unclicked: "Seguidor ainda não clicou",
  not_following: "Pessoa ainda não segue",
  unknown_follow: "Instagram não confirmou o follow",
  no_interaction: "A pessoa não interagiu com a DM",
  replied: "A pessoa respondeu depois do bônus",
  expired: "A janela de mensagens encerrou",
  opted_out: "A pessoa pediu para parar",
} as const;

export type CampaignScenario = keyof typeof scenarioLabels;
export type CampaignSimulation = {
  requireFollow: boolean;
  openingDmEnabled: boolean;
  stopOnReply: boolean;
  steps: { message: string; delayMinutes: number; condition: StepCondition }[];
};

type Outcome = "bonus" | "wait" | "send" | "skip" | "stop";
export type SimulatedAction = {
  outcome: Outcome;
  label: string;
  minutesAfterBonus?: number;
  message?: string;
};

/** Models decisions after a matched trigger. Uses fictitious timestamps and no provider calls. */
export function simulateCampaign(config: CampaignSimulation, scenario: CampaignScenario): SimulatedAction[] {
  if (scenario === "opted_out") {
    return [{ outcome: "stop", label: "O contato está silenciado para automações." }];
  }

  const actions: SimulatedAction[] = [];
  if (config.openingDmEnabled || config.requireFollow) {
    actions.push({ outcome: "send", label: "Envia a primeira DM com um pedido de interação." });
    if (scenario === "no_interaction") {
      return [...actions, { outcome: "wait", label: "Aguarda a pessoa interagir para continuar." }];
    }
  }
  if (config.requireFollow && (scenario === "not_following" || scenario === "unknown_follow")) {
    return [...actions, {
      outcome: "wait",
      label: scenario === "not_following"
        ? "O bônus fica pendente até a confirmação de seguidor."
        : "O bônus fica pendente até o Instagram devolver uma confirmação.",
    }];
  }

  actions.push({ outcome: "bonus", label: "Entrega a mensagem com o bônus." });
  if (scenario === "no_interaction" && config.steps.some(({ message }) => message.trim())) {
    return [...actions, { outcome: "wait", label: "A primeira DM sozinha não abre a janela de retorno." }];
  }

  const bonusAt = 60_000;
  const chainStartedAt = new Date(bonusAt);
  const interactionAt = new Date(scenario === "expired" ? bonusAt - 25 * 3_600_000 : 0);
  const lastInboundAt = scenario === "replied" ? new Date(bonusAt + 1) : null;
  let minutesAfterBonus = 0;
  for (const step of config.steps) {
    if (!step.message.trim()) continue;
    minutesAfterBonus += step.delayMinutes;
    const result = decideSequenceStep({
      condition: step.condition,
      clicked: scenario === "clicked",
      stopOnReply: config.stopOnReply,
      chainStartedAt,
      interactionAt,
      lastInboundAt,
      now: new Date(bonusAt + minutesAfterBonus * 60_000 + 1),
    });

    if (result.action === "stop") {
      actions.push({
        outcome: "stop", minutesAfterBonus,
        label: result.reason === "replied" ? "Encerra após a resposta." : "Encerra com a janela de envio fechada.",
      });
      break;
    }
    actions.push({
      outcome: result.action, minutesAfterBonus,
      label: result.action === "send" ? "Envia o retorno." : "Pula o retorno pela condição de clique.",
      message: result.action === "send" ? step.message : undefined,
    });
  }
  return actions;
}
