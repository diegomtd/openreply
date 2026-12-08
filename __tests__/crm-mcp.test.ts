import { describe, expect, it, vi } from "vitest";
import { handleCrmMcp } from "@/lib/crm/mcp";

const token = "read-credential-".repeat(3);
const workspaceId = "workspace-a";
const origin = "https://anzol.example";
const modern = "2026-07-28";
const summary = { etapas: [{ etapa: "NEW", leads: 2 }] };
const summarize = vi.fn(async () => summary);
const config = { token, workspaceId, summarize, origin };

const baseHeaders = { "content-type": "application/json", authorization: "Bearer " + token };
const req = (method: string, params = {}, headers = {}, id = 7) => new Request(origin + "/api/mcp", {
  method: "POST",
  headers: { ...baseHeaders, ...headers },
  body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
});

describe("MCP de leitura do Anzol", () => {
  it("exige credencial, workspace e origem válida", async () => {
    expect((await handleCrmMcp(req("tools/list", {}, { authorization: "Bearer wrong" }), config)).status).toBe(401);
    expect((await handleCrmMcp(req("tools/list"), { ...config, workspaceId: "" })).status).toBe(503);
    expect((await handleCrmMcp(req("tools/list", {}, { origin: "https://foreign.example" }), config)).status).toBe(403);
    expect((await handleCrmMcp(new Request(origin + "/api/mcp"), config)).status).toBe(405);
  });

  it("negocia o protocolo usado pelo Codex e anuncia apenas leitura", async () => {
    const init = await handleCrmMcp(req("initialize", { protocolVersion: "2025-06-18" }), config);
    expect((await init.json()).result.protocolVersion).toBe("2025-06-18");
    const list = await handleCrmMcp(req("tools/list"), config);
    expect((await list.json()).result.tools).toMatchObject([
      { name: "crm_resumo", annotations: { readOnlyHint: true } },
    ]);
  });

  it("usa o workspace da credencial e ignora pedidos de escrita ou de outro workspace", async () => {
    const answer = await handleCrmMcp(req("tools/call", { name: "crm_resumo", arguments: {} }), config);
    expect((await answer.json()).result.structuredContent).toEqual(summary);
    expect(summarize).toHaveBeenLastCalledWith(workspaceId);
    summarize.mockClear();
    for (const params of [
      { name: "crm_resumo", arguments: { workspaceId: "workspace-b" } },
      { name: "send_message", arguments: {} },
    ]) {
      expect((await (await handleCrmMcp(req("tools/call", params), config)).json()).error.code).toBe(-32602);
    }
    expect(summarize).not.toHaveBeenCalled();
  });

  it("implementa descoberta moderna e rejeita divergência entre cabeçalho e corpo", async () => {
    const meta = { "io.modelcontextprotocol/protocolVersion": modern };
    const headers = { "mcp-protocol-version": modern, "mcp-method": "server/discover" };
    const result = await handleCrmMcp(req("server/discover", { _meta: meta }, headers), config);
    expect((await result.json()).result.supportedVersions).toContain(modern);
    const wrong = await handleCrmMcp(req("tools/list", { _meta: meta }, headers), config);
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.code).toBe(-32020);
  });
});

describe("MCP Instagram operation credentials", () => {
  it("keeps commands private to the control token and passes the server workspace", async () => {
    const controlToken = "operation-credential-".repeat(3);
    const run = vi.fn().mockResolvedValue({ status: 200, body: { saved: true } });
    const config = {
      token, workspaceId, origin, summarize: vi.fn(),
      control: {
        token: controlToken,
        operations: [{
          definition: {
            name: "instagram_campanha_criar",
            description: "Criar campanha",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, openWorldHint: true },
          },
          run,
        }],
      },
    };
    const request = (secret: string, method: string, params?: object) => new Request(origin + "/api/mcp", {
      method: "POST",
      headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const names = async (secret: string) => {
      const response = await handleCrmMcp(request(secret, "tools/list"), config);
      const { result } = await response.json();
      return result.tools.map((tool: { name: string }) => tool.name);
    };
    expect(await names(token)).toEqual(["crm_resumo"]);
    expect(await names(controlToken)).toContain("instagram_campanha_criar");

    const params = { name: "instagram_campanha_criar", arguments: { conta: "@loja" } };
    const denied = await handleCrmMcp(request(token, "tools/call", params), config);
    expect((await denied.json()).error.code).toBe(-32602);
    expect(run).not.toHaveBeenCalled();

    const accepted = await handleCrmMcp(request(controlToken, "tools/call", params), config);
    expect((await accepted.json()).result.structuredContent).toEqual({ saved: true });
    expect(run).toHaveBeenCalledWith(workspaceId, { conta: "@loja" });
  });
});
