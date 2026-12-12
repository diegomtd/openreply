import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O agente de Comentários monta a automação de cada post. Estes testes travam o
// que não pode quebrar: nasce desligada, só liga com a chave de ambiente, e não
// rouba palavra-chave de outra automação ativa.

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    workspace: { findUnique: vi.fn().mockResolvedValue({ commercialPlan: "VENDAS" }) },
    instagramAccount: { findFirst: vi.fn(), findMany: vi.fn() },
    automation: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    dmLog: { groupBy: vi.fn() },
    trackedLink: { findMany: vi.fn() },
    contact: { findFirst: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/db/client", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "token" }));

import { handleAgentRequest } from "@/lib/agent/router";
import { keywordConflicts } from "@/lib/agent/automations";

const account = { id: "acc1", workspaceId: "ws1", instagramId: "ig1", username: "i_mdiego", accessToken: "enc", tokenInvalidAt: null, tokenInvalidReason: null };
const req = (method: string, path: string, body?: unknown) =>
  handleAgentRequest({ workspaceId: "ws1", method, path: path.split("/"), query: new URLSearchParams(), body });
const row = (over: Record<string, unknown> = {}) => ({
  id: "a1", name: "FIRMA", goal: "Criada pelo agente", postId: "p1", pendingNextReel: false, keywords: ["firma"], isActive: false,
  dmMessage: "oi", publicReplyMessages: [], createdAt: new Date("2026-11-02"), ...over,
});
const valido = { name: "Reel Firma", postId: "p1", keywords: ["firma", "firmahq"], dmMessage: "Te mandei o link 👇", linkUrl: "https://firmahq.oceanoazul.tech/", publicReplies: ["Te chamei no direct!"] };

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.instagramAccount.findFirst.mockResolvedValue(account);
  mockPrisma.automation.findMany.mockResolvedValue([]);
  mockPrisma.automation.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row({ ...data, id: "novo" }));
});

describe("automações pela API de agentes", () => {
  it("edita o requisito de seguir e os passos de um funil no perfil autorizado", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(row({
      followPromptMessage: null, followPromptButtonLabel: null, requireFollow: false,
    }));
    mockPrisma.automation.update.mockResolvedValue(row({ requireFollow: true, stopOnReply: true }));
    const result = await req("POST", "accounts/acc1/automations/a1/funnel", {
      requireFollow: true,
      followPromptMessage: "Me segue para receber o material.",
      followPromptButtonLabel: "Já segui",
      steps: [{ message: "Conseguiu acessar?", delayMinutes: 30, condition: "CLICKED" }],
      stopOnReply: true,
    });

    expect(result.status).toBe(200);
    expect(mockPrisma.automation.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "a1", instagramAccountId: "acc1", workspaceId: "ws1" },
      data: expect.objectContaining({
        requireFollow: true,
        stopOnReply: true,
        steps: {
          deleteMany: {},
          create: [{ order: 1, message: "Conseguiu acessar?", delayMinutes: 30, condition: "CLICKED" }],
        },
      }),
    }));
  });

  it("limita uma chamada do MCP ao workspace recebido do servidor", async () => {
    mockPrisma.instagramAccount.findFirst.mockResolvedValue(null);
    vi.stubEnv("OPENREPLY_AGENT_WORKSPACE_ID", "outra-configuracao");
    const result = await handleAgentRequest({
      method: "POST", path: ["accounts", "outra-conta", "automations", "a2", "funnel"],
      body: { stopOnReply: true }, query: new URLSearchParams(), workspaceId: "ws-mcp",
    });

    expect(result.status).toBe(404);
    expect(mockPrisma.instagramAccount.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workspaceId: "ws-mcp" }),
    }));
    expect(mockPrisma.automation.update).not.toHaveBeenCalled();
  });

  it("retorna métricas agregadas apenas da conta e separa direct dos cliques", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([row({ _count: { dmLogs: 2 } })]);
    mockPrisma.dmLog.groupBy.mockResolvedValueOnce([{ automationId: "a1", _count: { _all: 3 } }])
      .mockResolvedValueOnce([{ automationId: "a1", _count: { _all: 2 } }]);
    mockPrisma.trackedLink.findMany.mockResolvedValue([
      { automationId: "a1", label: "App Store", _count: { clicks: 4 } },
      { automationId: "a1", label: "Site", _count: { clicks: 1 } },
    ]);
    const res = await req("GET", "accounts/acc1/automations");
    expect(res).toMatchObject({ status: 200, body: { automations: [{ sent: 2,
      funnel: { commentTriggers: 3, commentDmsSent: 2, linkClicks: 5,
        buttons: [{ label: "App Store", clicks: 4 }, { label: "Site", clicks: 1 }] },
    }] } });
    expect(mockPrisma.dmLog.groupBy.mock.calls[1][0].where).toMatchObject({
      instagramAccountId: "acc1", status: "SENT", dmSentAt: { not: null }, commentId: { not: { contains: ":" } },
    });
    expect(mockPrisma.trackedLink.findMany.mock.calls[0][0].where).toMatchObject({ workspaceId: "ws1" });
  });

  it("cria sempre desligada, marcada como do agente, com link rastreado", async () => {
    const res = await req("POST", "accounts/acc1/automations", valido);
    expect(res.status).toBe(201);
    const data = mockPrisma.automation.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ isActive: false, goal: "Criada pelo agente", matchAnyPost: false, matchAnyWord: false, sendFrequency: "ONCE_PER_CONTACT", publicReplyEnabled: true });
    expect(data.trackedLinks.create[0].destinationUrl).toBe("https://firmahq.oceanoazul.tech/");
  });

  it("botões extras: App Store + navegador, em ordem, no máximo 3 no total", async () => {
    const corpo = { ...valido, linkUrl: "https://apps.apple.com/br/app/x/id1", linkButtonLabel: "Baixar no iPhone", extraLinks: [{ url: "https://maemind.com/", label: "Usar no navegador" }] };
    expect((await req("POST", "accounts/acc1/automations", corpo)).status).toBe(201);
    const links = mockPrisma.automation.create.mock.calls[0][0].data.trackedLinks.create;
    expect(links.map((l: { destinationUrl: string }) => l.destinationUrl)).toEqual(["https://apps.apple.com/br/app/x/id1", "https://maemind.com/"]);
    expect(links[1].label).toBe("Usar no navegador");
    expect(links[1].createdAt.getTime()).toBeGreaterThan(links[0].createdAt.getTime());
    expect((await req("POST", "accounts/acc1/automations", { ...corpo, extraLinks: [1, 2, 3].map(() => corpo.extraLinks[0]) })).status).toBe(400);
    const { linkUrl: _sem, ...semLink } = corpo;
    expect((await req("POST", "accounts/acc1/automations", semLink)).status).toBe(400);
  });

  it("recusa qualquer-palavra, frequência sempre e post + próximo Reel juntos", async () => {
    expect((await req("POST", "accounts/acc1/automations", { ...valido, keywords: [] })).status).toBe(400);
    expect((await req("POST", "accounts/acc1/automations", { ...valido, sendFrequency: "ALWAYS" })).status).toBe(400);
    expect((await req("POST", "accounts/acc1/automations", { ...valido, pendingNextReel: true })).status).toBe(400);
    expect(mockPrisma.automation.create).not.toHaveBeenCalled();
  });

  it("recusa palavra-chave que outra automação ativa já usa no mesmo post", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ name: "FIRMA antiga", postId: null, matchAnyPost: true, matchAnyWord: false, keywords: ["FIRMA"] }]);
    const res = await req("POST", "accounts/acc1/automations", valido);
    expect(res.status).toBe(409);
    expect(mockPrisma.automation.create).not.toHaveBeenCalled();
  });

  it("pausa sempre; liga só com OPENREPLY_AGENT_CAN_ACTIVATE=1", async () => {
    vi.stubEnv("OPENREPLY_AGENT_CAN_ACTIVATE", undefined);
    mockPrisma.automation.findFirst.mockResolvedValue(row({ isActive: true }));
    mockPrisma.automation.update.mockImplementation(async ({ data }: { data: { isActive: boolean } }) => row(data));
    expect((await req("POST", "accounts/acc1/automations/a1/pause")).status).toBe(200);
    expect((await req("POST", "accounts/acc1/automations/a1/activate")).status).toBe(403);
    vi.stubEnv("OPENREPLY_AGENT_CAN_ACTIVATE", "0");
    expect((await req("POST", "accounts/acc1/automations/a1/activate")).status).toBe(403);
    expect(mockPrisma.automation.update).toHaveBeenCalledTimes(1);
    vi.stubEnv("OPENREPLY_AGENT_CAN_ACTIVATE", "1");
    expect((await req("POST", "accounts/acc1/automations/a1/activate")).status).toBe(200);
    expect(mockPrisma.automation.update).toHaveBeenCalledTimes(2);
  });

  it("não mexe em automação de outra conta", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(null);
    expect((await req("POST", "accounts/acc1/automations/outra/pause")).status).toBe(404);
  });

  it("conflito ignora outro post e acentos/maiúsculas contam como iguais", () => {
    const ativas = [{ name: "X", postId: "p2", matchAnyPost: false, matchAnyWord: false, keywords: ["firma"] }];
    expect(keywordConflicts(["firma"], "p1", ativas)).toEqual([]);
    expect(keywordConflicts(["FIRMA!"], "p2", ativas)).toHaveLength(1);
  });

  it("funil: passos em ordem, robô sai quando a pessoa responde, gatilho no direct opcional", async () => {
    const steps = [
      { message: "Conseguiu abrir?", delayMinutes: 180, condition: "NOT_CLICKED" },
      { message: "Me conta: tu usaria pra quê?", delayMinutes: 60, condition: "CLICKED" },
    ];
    const res = await req("POST", "accounts/acc1/automations", { ...valido, steps, dmTrigger: true });
    expect(res.status).toBe(201);
    const data = mockPrisma.automation.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ stopOnReply: true, dmTriggerEnabled: true, isActive: false });
    expect(data.steps.create).toEqual([
      { order: 1, message: "Conseguiu abrir?", delayMinutes: 180, condition: "NOT_CLICKED" },
      { order: 2, message: "Me conta: tu usaria pra quê?", delayMinutes: 60, condition: "CLICKED" },
    ]);
  });

  it("funil: recusa atrasos que passam de 24 h e mais de 3 passos", async () => {
    const longo = [{ message: "a", delayMinutes: 1000 }, { message: "b", delayMinutes: 500 }];
    expect((await req("POST", "accounts/acc1/automations", { ...valido, steps: longo })).status).toBe(400);
    const muitos = [1, 2, 3, 4].map((n) => ({ message: "m" + n }));
    expect((await req("POST", "accounts/acc1/automations", { ...valido, steps: muitos })).status).toBe(400);
    expect(mockPrisma.automation.create).not.toHaveBeenCalled();
  });

  it("etiqueta e nota do contato: só formato válido, sem mexer em opt-out", async () => {
    mockPrisma.contact.findFirst.mockResolvedValue({ id: "c1", tags: ["veio-do-reel", "frio"] });
    mockPrisma.contact.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ igsid: "u1", username: "ana", ...data }));
    const res = await req("POST", "accounts/acc1/contacts/u1/tags", { add: ["Lead-Quente", "com espaço"], remove: ["frio"], note: "  quer pra imobiliária  " });
    expect(res.status).toBe(200);
    const data = mockPrisma.contact.update.mock.calls[0][0].data;
    expect(data).toEqual({ tags: ["veio-do-reel", "lead-quente"], note: "quer pra imobiliária" });
    mockPrisma.contact.findFirst.mockResolvedValue(null);
    expect((await req("POST", "accounts/acc1/contacts/x/tags", { add: ["a"] })).status).toBe(404);
  });
});
