import { NextRequest, NextResponse } from "next/server";
import { checkAgentAuth, isAgentReadPath } from "@/lib/agent/auth";
import { handleAgentRequest } from "@/lib/agent/router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ path: string[] }> };

// API de agentes. Contrato e regras em docs/agent-api.md.
async function handle(request: NextRequest, { params }: RouteProps) {
  const auth = checkAgentAuth(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { path } = await params;
  if (auth.readWorkspaceId && !isAgentReadPath(request.method, path)) {
    return NextResponse.json({ error: "This token cannot access this route." }, { status: 403 });
  }

  let body: unknown = undefined;
  if (request.method === "POST") {
    body = await request.json().catch(() => undefined);
  }

  const result = await handleAgentRequest({
    method: request.method,
    path,
    query: request.nextUrl.searchParams,
    body,
    readWorkspaceId: auth.readWorkspaceId,
  });
  return NextResponse.json(result.body, { status: result.status });
}

export const GET = handle;
export const POST = handle;
