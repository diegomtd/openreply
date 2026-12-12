import { describe, expect, it, vi } from "vitest";

const { channel, request } = vi.hoisted(() => ({
  channel: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({ prisma: { easyInstagramChannel: { findFirst: channel } } }));
vi.mock("@/lib/easy-instagram/connections", () => ({ canConnectEasyInstagram: async () => true }));
vi.mock("@/lib/easy-instagram/client", () => ({ easyRequest: request, EasyInstagramError: Error }));

import { parseGuidedDraft } from "../lib/easy-instagram/campaign-draft";
import { operateEasyWorkspaceAccount, toEasyAutomation } from "../lib/easy-instagram/operations";

const comment = {
  name: "Catálogo da loja",
  message: "Oi! Aqui está o catálogo.",
  flow: { trigger: "comment", keywords: ["CATÁLOGO"] },
} as const;
const followUp = {
  name: "Orçamento",
  message: "Te ajudo com o orçamento.",
  flow: { trigger: "direct", keywords: ["ORÇAMENTO"], followUp: { minutes: 60, text: "Quer ajuda para escolher?" } },
} as const;

describe("campanha guiada para Instagram", () => {
  it("aceita o bloco do ChatGPT e gera um rascunho de regras e texto", () => {
    const parsed = parseGuidedDraft("```json\n" + JSON.stringify(comment) + "\n```");
    expect(parsed).not.toBeNull();
    expect(toEasyAutomation(parsed!)).toEqual({
      name: comment.name,
      trigger: { type: "comment_received", match: "keyword", keywords: ["CATÁLOGO"], keyword_mode: "exact" },
      steps: [{ type: "reply_text", text: comment.message }],
      enabled: false,
    });
  });

  it("rejeita ativação importada e retorno em campanha de comentário", () => {
    expect(parseGuidedDraft(JSON.stringify({ ...comment, enabled: true }))).toBeNull();
    expect(parseGuidedDraft(JSON.stringify({
      ...comment, flow: { ...comment.flow, followUp: followUp.flow.followUp },
    }))).toBeNull();
  });

  it("restringe retornos e menus no Essencial e salva o rascunho no Vendas", async () => {
    request.mockReset();
    const parsed = parseGuidedDraft(JSON.stringify(followUp))!;
    const command = { action: "draft", accountId: "ig-1", draft: parsed } as const;
    channel.mockResolvedValueOnce({ id: "ch-1", account: { workspace: { commercialPlan: "ESSENCIAL" } } });
    expect((await operateEasyWorkspaceAccount("workspace-a", command)).status).toBe(403);
    expect(request).not.toHaveBeenCalled();

    channel.mockResolvedValueOnce({ id: "ch-1", account: { workspace: { commercialPlan: "VENDAS" } } });
    request.mockResolvedValueOnce({ id: "auto-1", name: parsed.name, channel_id: "ch-1", enabled: false });
    expect((await operateEasyWorkspaceAccount("workspace-a", command)).status).toBe(201);
    expect(request).toHaveBeenCalledWith("/channels/ch-1/automations", "POST", {
      name: parsed.name,
      trigger: { type: "dm_received", match: "keyword", keywords: ["ORÇAMENTO"], keyword_mode: "exact" },
      steps: [
        { type: "reply_text", text: followUp.message },
        { type: "wait", minutes: 60 },
        { type: "reply_text", text: followUp.flow.followUp.text },
      ],
      enabled: false,
    });
  });

  it("consulta a campanha antes de ativar um fluxo avançado no Essencial", async () => {
    request.mockReset();
    channel.mockResolvedValueOnce({ id: "ch-1", account: { workspace: { commercialPlan: "ESSENCIAL" } } });
    request.mockResolvedValueOnce({
      id: "auto-1", name: "Retorno", channel_id: "ch-1", enabled: false,
      trigger: { type: "dm_received", match: "keyword" }, steps: [{ type: "wait" }],
    });
    const result = await operateEasyWorkspaceAccount("workspace-a", {
      action: "status", accountId: "ig-1", automationId: "auto-1", enabled: true,
    });
    expect(result.status).toBe(403);
    expect(request.mock.calls).toEqual([["/automations/auto-1"]]);
  });
});
