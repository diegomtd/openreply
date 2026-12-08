import { NextRequest } from "next/server";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { canEditCampaigns } from "@/lib/workspace-permissions";
import { easyOperation, easyWorkspaceStatus, inspectEasyWorkspaceAccount, operateEasyWorkspaceAccount } from "@/lib/easy-instagram/operations";

export async function GET(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return Response.json({ error: "Entre no Anzol." }, { status: 401 });
  const accountId = request.nextUrl.searchParams.get("conta");
  if (accountId) {
    const reply = await inspectEasyWorkspaceAccount(context.workspaceId, accountId);
    return Response.json(reply.body, { status: reply.status });
  }
  return Response.json({
    ...(await easyWorkspaceStatus(context.workspaceId)), canEdit: canEditCampaigns(context.role),
  });
}

export async function POST(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return Response.json({ error: "Entre no Anzol." }, { status: 401 });
  if (!canEditCampaigns(context.role)) return Response.json({ error: "A operação requer acesso de editor." }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Envie JSON." }, { status: 415 });
  }
  const input = easyOperation.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: input.error.issues[0]?.message ?? "Confira os campos." }, { status: 400 });
  const reply = await operateEasyWorkspaceAccount(context.workspaceId, input.data);
  return Response.json(reply.body, { status: reply.status });
}
