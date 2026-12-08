import { instagramMcpOperations } from "@/lib/agent/mcp-instagram";
import { handleCrmMcp } from "@/lib/crm/mcp";
import { crmSummary } from "@/lib/crm/store";

export const runtime = "nodejs";

function respond(request: Request) {
  return handleCrmMcp(request, {
    token: process.env.ANZOL_MCP_TOKEN,
    control: { token: process.env.ANZOL_MCP_CONTROL_TOKEN, operations: instagramMcpOperations },
    workspaceId: process.env.ANZOL_MCP_WORKSPACE_ID,
    origin: process.env.ANZOL_MCP_ORIGIN,
    summarize: crmSummary,
  });
}

export const POST = respond;
export const GET = respond;
export const DELETE = respond;
