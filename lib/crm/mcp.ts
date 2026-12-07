import { createHash, timingSafeEqual } from "node:crypto";

import { crmCardHtml, crmCardResource } from "./card";

const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SUPPORTED = [MODERN, ...LEGACY];
const SERVER = { name: "anzol-crm", version: "1.0.0" };
const TOOL = "crm_resumo";
const capabilities = { tools: {}, resources: {} };
const INSTRUCTIONS = "Consulte o CRM do Direct no workspace autorizado. A credencial de operação também permite configurar campanhas, acompanhar retornos e operar o Instagram conectado. Use os comandos de envio e publicação somente quando solicitados pelo usuário.";


const tools = [{
  name: TOOL,
  description: "Mostra leads por etapa, retornos pendentes e as origens de leads no Direct.",
  _meta: { ui: { resourceUri: crmCardResource.uri } },
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}];

const headers = { "Cache-Control": "no-store" };
const limit = 16_384;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function digest(secret: string) {
  return createHash("sha256").update(secret).digest();
}

function isAuthorized(header: string | null, token: string) {
  const supplied = /^Bearer ([^\s]+)$/i.exec(header ?? "")?.[1];
  return Boolean(supplied && timingSafeEqual(digest(supplied), digest(token)));
}

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > limit) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new RangeError();
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export type McpOperation = {
  definition: {
    name: string;
    description: string;
    inputSchema: object;
    annotations: { readOnlyHint: boolean; openWorldHint: boolean };
  };
  run: (workspaceId: string, args: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
};

type McpConfig = {
  token?: string;
  control?: { token?: string; operations: McpOperation[] };
  workspaceId?: string;
  origin?: string;
  summarize: (workspaceId: string) => Promise<unknown>;
};

export async function handleCrmMcp(request: Request, config: McpConfig): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== (config.origin ?? new URL(request.url).origin)) {
    return new Response(null, { status: 403, headers });
  }
  const workspaceId = config.workspaceId?.trim();
  const readToken = config.token && config.token.length >= 32 ? config.token : undefined;
  const secret = config.control?.token;
  const controlToken = secret && secret.length >= 32 && secret !== config.token ? secret : undefined;
  if (!workspaceId || (!readToken && !controlToken)) {
    return new Response(null, { status: 503, headers });
  }
  const authorization = request.headers.get("authorization");
  const canOperate = Boolean(controlToken && isAuthorized(authorization, controlToken));
  if (!canOperate && !(readToken && isAuthorized(authorization, readToken))) {
    return new Response(null, { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer realm=\"Anzol CRM\"" } });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return new Response(null, { status: 415, headers });
  }

  let body;
  try {
    body = record(await readBody(request));
  } catch (error) {
    if (error instanceof RangeError) return new Response(null, { status: 413, headers });
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers });
  }

  const method = body?.method;
  const params = record(body?.params);
  const requestId = body?.id;
  const hasId = typeof requestId === "string" || typeof requestId === "number";
  const id = hasId ? requestId : null;
  const fail = (code: number, message: string, status = 200, data?: object) => Response.json({
    jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) },
  }, { status, headers });
  if (body?.jsonrpc !== "2.0" || typeof method !== "string") return fail(-32600, "Invalid Request", 400);

  const version = request.headers.get("mcp-protocol-version");
  const declared = record(params?._meta)?.["io.modelcontextprotocol/protocolVersion"];
  if (version && !SUPPORTED.includes(version)) {
    return fail(-32022, "Unsupported protocol version", 400, { supported: SUPPORTED, requested: version });
  }
  const modern = version === MODERN || declared === MODERN;
  if (modern && (
    version !== MODERN || declared !== MODERN || request.headers.get("mcp-method") !== method ||
    (method === "tools/call" && request.headers.get("mcp-name") !== params?.name)
  )) {
    return fail(-32020, "MCP headers do not match the request", 400);
  }
  if (!hasId) return new Response(null, { status: 202, headers });

  const reply = (result: object) => Response.json({
    jsonrpc: "2.0", id,
    result: modern ? {
      resultType: "complete", ...result, _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
    } : result,
  }, { headers });

  if (method === "server/discover" && modern) {
    return reply({ supportedVersions: SUPPORTED, capabilities, instructions: INSTRUCTIONS });
  }
  if (method === "initialize" && !modern) {
    const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
    return reply({
      protocolVersion: LEGACY.includes(requested) ? requested : LEGACY[0],
      capabilities,
      serverInfo: SERVER,
      instructions: INSTRUCTIONS,
    });
  }
  if (method === "ping") return reply({});
  if (method === "resources/list") return reply({ resources: [crmCardResource] });
  if (method === "resources/read") {
    if (params?.uri !== crmCardResource.uri) return fail(-32002, "Resource not found");
    return reply({
      contents: [{
        uri: crmCardResource.uri,
        mimeType: crmCardResource.mimeType,
        text: crmCardHtml,
        _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
      }],
    });
  }
  const operations = canOperate ? config.control?.operations ?? [] : [];
  if (method === "tools/list") {
    return reply({ tools: [...tools, ...operations.map(({ definition }) => definition)] });
  }
  if (method !== "tools/call") return fail(-32601, "Method not found", modern ? 404 : 200);
  const args = record(params?.arguments);
  if (params?.arguments !== undefined && !args) return fail(-32602, "Invalid tool arguments");

  const operation = operations.find(({ definition }) => definition.name === params?.name);
  if (operation) {
    try {
      const { status, body } = await operation.run(workspaceId, args ?? {});
      const content = [{ type: "text", text: JSON.stringify(body) }];
      return status >= 400
        ? reply({ isError: true, content })
        : reply({ content, structuredContent: body });
    } catch {
      return reply({
        isError: true,
        content: [{ type: "text", text: "Não foi possível concluir o comando do Anzol agora." }],
      });
    }
  }
  if (params?.name !== TOOL || (args && Object.keys(args).length)) {
    return fail(-32602, "Invalid tool name or arguments");
  }

  try {
    const result = await config.summarize(workspaceId);
    const structured = record(result);
    const withLink = structured && config.origin?.startsWith("https://")
      ? { ...structured, urlCrm: new URL("/crm", config.origin).href }
      : result;
    return reply({
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: withLink,
    });
  } catch {
    return reply({
      isError: true,
      content: [{ type: "text", text: "Não foi possível consultar o CRM agora." }],
    });
  }
}
