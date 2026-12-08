const raw = process.env.ANZOL_MCP_URL;
const token = process.env.ANZOL_MCP_TOKEN;
if (!raw || !token || token.length < 32) {
  console.error("Configure ANZOL_MCP_URL e injete ANZOL_MCP_TOKEN para a homologação.");
  process.exit(2);
}

const url = new URL(raw);
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) {
  throw new Error("Use a URL do MCP por HTTPS, sem parâmetros ou credenciais.");
}

async function rpc(id, method, params, version) {
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(version ? { "mcp-protocol-version": version } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (!response.ok) throw new Error("MCP retornou HTTP " + response.status);
  const reply = await response.json();
  if (reply.id !== id || reply.error || !reply.result || reply.result.isError) {
    throw new Error("Falha ao executar " + method);
  }
  return reply.result;
}

const session = await rpc(1, "initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "anzol-cloud-check", version: "1.0.0" },
});
const version = session.protocolVersion;
const ready = await fetch(url, {
  method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
  headers: {
    authorization: "Bearer " + token,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": version,
  },
  body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
});
if (ready.status !== 202) throw new Error("A confirmação de inicialização falhou.");
const list = await rpc(2, "tools/list", {}, version);
if (!list.tools.some((tool) => tool.name === "crm_resumo")) {
  throw new Error("O MCP não anunciou crm_resumo.");
}
const summary = await rpc(3, "tools/call", { name: "crm_resumo", arguments: {} }, version);
console.log(JSON.stringify(summary.structuredContent, null, 2));
