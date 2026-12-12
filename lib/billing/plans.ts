export const instagramPlanIds = ["ESSENCIAL", "VENDAS"] as const;
export const pilotPlanIds = [...instagramPlanIds, "OPERACAO"] as const;

export type InstagramPlan = (typeof instagramPlanIds)[number];
export type PilotPlan = (typeof pilotPlanIds)[number];

type Plan = {
  id: PilotPlan;
  name: string;
  monthlyPrice: number;
  description: string;
  features: readonly string[];
  comingSoon: boolean;
};

export const pilotPlans = [
  {
    id: "ESSENCIAL",
    name: "Essencial",
    monthlyPrice: 69,
    description: "Para quem já recebe pedidos de preço ou catálogo pelo Instagram.",
    features: [
      "1 Instagram profissional com gatilhos de comentário e Direct",
      "CRM com origem da conversa e tarefas de retorno",
      "Criação guiada de campanhas com o ChatGPT",
    ],
    comingSoon: false,
  },
  {
    id: "VENDAS",
    name: "Vendas",
    monthlyPrice: 99,
    description: "Para quem precisa acompanhar conversas até a proposta ou a venda.",
    features: [
      "Tudo do Essencial",
      "Retornos automáticos em fluxos iniciados no Direct",
      "Boas-vindas no primeiro Direct com opções de atendimento",
    ],
    comingSoon: false,
  },
  {
    id: "OPERACAO",
    name: "Operação",
    monthlyPrice: 249,
    description: "Lista de interesse para quem quer reunir Instagram e WhatsApp no CRM.",
    features: [
      "Recursos do plano Vendas",
      "1 Instagram e 1 número de WhatsApp Business na futura integração",
      "Coexistência prevista para números elegíveis no app e no CRM",
    ],
    comingSoon: true,
  },
] as const satisfies readonly Plan[];

export function allowsAdvancedInstagram(plan: InstagramPlan | null | undefined) {
  return plan !== "ESSENCIAL";
}

export function pilotPlanLabel(plan: string | null | undefined) {
  return pilotPlans.find(({ id }) => id === plan)?.name ?? "Piloto inicial";
}
