import { z } from "zod";
import { easyOperation, easyWorkspaceStatus, inspectEasyWorkspaceAccount, operateEasyWorkspaceAccount } from "@/lib/easy-instagram/operations";
import { openingExperimentStats } from "@/lib/funnels/opening-experiment-store";
import { prisma } from "@/lib/db/client";
import { welcomeFlowSchema } from "@/lib/instagram/welcome";
import { getWelcomeConfiguration, setWelcomeConfiguration } from "@/lib/instagram/welcome-config";
import { createBody, editFunnelBody } from "@/lib/agent/automations";
import { handleAgentRequest, type AgentResponse } from "@/lib/agent/router";
import type { McpOperation } from "@/lib/crm/mcp";
import { scenarioLabels, simulateCampaign, type CampaignScenario } from "@/lib/funnels/simulation";
import { CRM_STAGES } from "@/lib/crm/policy";
import { crmAction, loadCrmBoard, updateCrm } from "@/lib/crm/store";

const id = z.string().trim().min(1).max(180);
const account = { conta: id.describe("Perfil conectado, como @nome ou ID interno.") };
const message = z.string().trim().min(1).max(1000);
const readResources = z.enum([
  "media", "insights", "comments", "conversations", "contacts",
  "automations", "discovery", "publish", "publish-limit",
]);

const ok = (body: object): AgentResponse => ({ status: 200, body });

function operation<S extends z.ZodType>(
  name: string,
  description: string,
  schema: S,
  readOnlyHint: boolean,
  run: (workspaceId: string, args: z.output<S>) => Promise<AgentResponse>
): McpOperation {
  return {
    definition: {
      name, description,
      inputSchema: z.toJSONSchema(schema, { io: "input" }),
      annotations: { readOnlyHint, openWorldHint: true },
    },
    async run(workspaceId, args) {
      const parsed = schema.safeParse(args);
      if (!parsed.success) {
        return { status: 400, body: { error: parsed.error.issues.map((issue) => issue.message).join(" ") } };
      }
      return run(workspaceId, parsed.data);
    },
  };
}

function agent(
  workspaceId: string,
  path: string[],
  options: { body?: unknown; query?: Record<string, string>; write?: boolean } = {}
) {
  return handleAgentRequest({
    workspaceId,
    useVerifiedWindow: true,
    path: path.map(encodeURIComponent),
    method: options.write ? "POST" : "GET",
    query: new URLSearchParams(options.query),
    body: options.body,
  });
}

export const instagramMcpOperations = [
  operation("instagram_contas", "Lista os perfis de Instagram e o estado das conexões.", z.strictObject({}), true,
    (workspaceId) => agent(workspaceId, ["accounts"])),
  operation("instagram_consultar",
    "Consulta posts, métricas, comentários, conversas, contatos, campanhas ou publicações. Para detalhes de uma campanha ou conversa, informe seu ID.",
    z.strictObject({
      ...account, recurso: readResources, id: id.optional(),
      filtros: z.record(z.string().max(32), z.string().max(120)).optional(),
    }), true, (workspaceId, args) => agent(
      workspaceId, ["accounts", args.conta, args.recurso, ...(args.id ? [args.id] : [])], { query: args.filtros }
    )),
  operation("instagram_boas_vindas_consultar", "Consulta a configuração de boas-vindas ao primeiro Direct.",
    z.strictObject(account), true, async (workspaceId, args) => {
      const result = await getWelcomeConfiguration(workspaceId, args.conta);
      return result ? ok(result) : { status: 404, body: { error: "Perfil indisponível." } };
    }),
  operation("instagram_boas_vindas_configurar", "Salva as boas-vindas do primeiro Direct, com uma a três opções, respostas e etiquetas. Ative somente quando o usuário solicitar.",
    z.strictObject({ ...account, fluxo: welcomeFlowSchema }), false, async (workspaceId, args) => {
      if (args.fluxo.enabled && process.env.OPENREPLY_AGENT_CAN_ACTIVATE !== "1") {
        return { status: 403, body: { error: "A ativação pelo MCP está desabilitada." } };
      }
      const current = await getWelcomeConfiguration(workspaceId, args.conta);
      const saved = current && await setWelcomeConfiguration(workspaceId, current.id, args.fluxo, "MCP");
      return saved ? ok({ flow: args.fluxo }) : { status: 404, body: { error: "Perfil indisponível." } };
    }),
  operation("instagram_campanha_teste_ab", "Mostra os envios, leituras e toques de cada abertura do teste A/B da campanha.",
    z.strictObject({ id }), true, async (workspaceId, args) => {
      const automation = await prisma.automation.findFirst({ where: { id: args.id, workspaceId } });
      return automation
        ? ok({ variacoes: await openingExperimentStats(workspaceId, automation) })
        : { status: 404, body: { error: "Campanha não encontrada." } };
    }),
  operation("instagram_easy_consultar", "Lista perfis na EasyCoexistence ou consulta campanhas e publicações de um perfil desse provedor.",
    z.strictObject({ conta: id.optional() }), true, async (workspaceId, args) => args.conta
      ? inspectEasyWorkspaceAccount(workspaceId, args.conta)
      : ok(await easyWorkspaceStatus(workspaceId))),
  operation("instagram_easy_operar", "Salva rascunhos, simula, ativa campanhas e publica pelo provedor EasyCoexistence. A ativação e divulgação exigem solicitação explícita.",
    z.strictObject({ comando: easyOperation }), false, async (workspaceId, args) => {
      if (args.comando.action === "status" && args.comando.enabled && process.env.OPENREPLY_AGENT_CAN_ACTIVATE !== "1") {
        return { status: 403, body: { error: "A ativação pelo MCP está desabilitada." } };
      }
      if (args.comando.action === "publish" && process.env.OPENREPLY_AGENT_CAN_PUBLISH !== "1") {
        return { status: 403, body: { error: "A publicação pelo MCP está desabilitada." } };
      }
      return operateEasyWorkspaceAccount(workspaceId, args.comando);
    }),
  operation("instagram_logs", "Consulta envios, falhas e pendências das campanhas.",
    z.strictObject({ desde: z.iso.datetime().optional(), limite: z.number().int().min(1).max(500).optional() }),
    true, (workspaceId, args) => {
      const query: Record<string, string> = {};
      if (args.desde) query.since = args.desde;
      if (args.limite) query.limit = String(args.limite);
      return agent(workspaceId, ["logs"], { query });
    }),
  operation("instagram_simular_campanha",
    "Simula a entrega do bônus e dos retornos com perfis fictícios. Informe os campos do rascunho ou os do funil consultado.",
    z.strictObject({
      cenario: z.enum(Object.keys(scenarioLabels) as [CampaignScenario, ...CampaignScenario[]]),
      funil: z.strictObject({
        requireFollow: z.boolean(),
        openingDmEnabled: z.boolean(),
        stopOnReply: z.boolean(),
        steps: z.array(z.object({
          message: z.string().max(1000), delayMinutes: z.number().int().min(0).max(1440),
          condition: z.enum(["ALWAYS", "CLICKED", "NOT_CLICKED"]),
        })).max(3),
      }),
    }), true, async (_workspaceId, args) => ok({ etapas: simulateCampaign(args.funil, args.cenario) })),
  operation("instagram_campanha_criar",
    "Cria uma campanha desligada. Configure a mensagem do bônus, o botão de início, a checagem de seguidor e os passos com atraso e condição. Para abrir a janela de novos comentaristas, inclua um botão de interação.",
    z.strictObject({ ...account, campanha: createBody }), false,
    (workspaceId, args) => agent(workspaceId, ["accounts", args.conta, "automations"], {
      write: true, body: args.campanha,
    })),
  operation("instagram_campanha_editar_funil",
    "Configura o botão de abertura, a exigência de seguir e os retornos da campanha. Quando informados, os passos substituem a sequência atual.",
    z.strictObject({ ...account, id, funil: editFunnelBody }), false,
    (workspaceId, args) => agent(workspaceId, ["accounts", args.conta, "automations", args.id, "funnel"], {
      write: true, body: args.funil,
    })),
  operation("instagram_campanha_estado",
    "Pausa ou ativa uma campanha. A ativação depende da permissão configurada pelo dono do ambiente.",
    z.strictObject({ ...account, id, estado: z.enum(["pausar", "ativar"]) }), false,
    (workspaceId, args) => agent(
      workspaceId, ["accounts", args.conta, "automations", args.id, args.estado === "ativar" ? "activate" : "pause"],
      { write: true }
    )),
  operation("instagram_responder",
    "Responde um Direct elegível ou um comentário. Use somente quando o usuário pedir o envio.",
    z.strictObject({
      ...account, id, mensagem: message,
      destino: z.enum(["direct", "comentario_publico", "comentario_privado"]),
    }), false, (workspaceId, args) => {
      if (args.destino === "direct") {
        return agent(workspaceId, ["accounts", args.conta, "messages"], {
          write: true, body: { recipientId: args.id, text: args.mensagem },
        });
      }
      const action = args.destino === "comentario_publico" ? "reply" : "private-reply";
      return agent(workspaceId, ["accounts", args.conta, "comments", args.id, action], {
        write: true, body: { message: args.mensagem },
      });
    }),
  operation("instagram_ocultar_comentario", "Altera a visibilidade de um comentário.",
    z.strictObject({ ...account, id, oculto: z.boolean() }), false,
    (workspaceId, args) => agent(workspaceId, ["accounts", args.conta, "comments", args.id, "hide"], {
      write: true, body: { hidden: args.oculto },
    })),
  operation("instagram_etiquetar_contato", "Atualiza etiquetas e a nota de um contato do Direct.",
    z.strictObject({
      ...account, id, adicionar: z.array(z.string().max(40)).max(30).optional(),
      remover: z.array(z.string().max(40)).max(30).optional(), nota: z.string().max(4000).optional(),
    }), false, (workspaceId, args) => agent(workspaceId, ["accounts", args.conta, "contacts", args.id, "tags"], {
      write: true, body: { add: args.adicionar, remove: args.remover, note: args.nota },
    })),
  operation("instagram_publicar",
    "Prepara um Reel ou carrossel, ou publica um contêiner pronto. Só publique com autorização do usuário e com a permissão de publicação ativa.",
    z.strictObject({
      ...account,
      operacao: z.discriminatedUnion("acao", [
        z.strictObject({
          acao: z.literal("preparar_reel"), videoUrl: z.url().max(2000), caption: z.string().max(2200),
          coverUrl: z.url().max(2000).optional(), shareToFeed: z.boolean().optional(),
          thumbOffsetMs: z.number().int().min(0).optional(),
          trial: z.enum(["MANUAL", "SS_PERFORMANCE"]).optional(),
        }),
        z.strictObject({
          acao: z.literal("preparar_carrossel"), imageUrls: z.array(z.url().max(2000)).min(2).max(10),
          caption: z.string().max(2200),
        }),
        z.strictObject({ acao: z.literal("publicar"), containerId: id }),
      ]),
    }), false, (workspaceId, args) => {
      const { operacao: op } = args;
      const path = ["accounts", args.conta, "publish"];
      return op.acao === "publicar"
        ? agent(workspaceId, [...path, op.containerId, "go"], { write: true })
        : agent(workspaceId, path, { write: true, body: op });
    }),
  operation("crm_leads", "Lista os leads e tarefas por etapa e, se informado, por perfil do Instagram.",
    z.strictObject({
      perfilId: id.optional(), etapa: z.enum(CRM_STAGES).optional(),
      pendencia: z.enum(["overdue", "review", "unassigned"]).optional(),
      pagina: z.number().int().min(1).max(1000).optional(),
    }), true, async (workspaceId, args) => ok({
      etapas: await loadCrmBoard({
        workspaceId, instagramAccountId: args.perfilId, stage: args.etapa,
        filter: args.pendencia, page: args.pagina ?? 1,
      }),
    })),
  operation("crm_atualizar",
    "Altera etapa ou responsável, pausa a automação do lead, ou agenda e conclui retornos.",
    z.strictObject({ acao: crmAction }), false, async (workspaceId, args) => {
      const { status, error } = await updateCrm(workspaceId, args.acao);
      return { status, body: error ? { error } : { atualizou: true } };
    }),
];
