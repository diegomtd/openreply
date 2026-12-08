import { canOperateInbox } from "@/lib/workspace-permissions";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { crmAction, updateCrm } from "@/lib/crm/store";

export async function POST(request: Request) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return Response.json({ error: "Entre no Anzol para usar o CRM." }, { status: 401 });

  if (!canOperateInbox(context.role)) {
    return Response.json({ error: "Seu papel permite consultar o CRM." }, { status: 403 });
  }

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Envie JSON." }, { status: 415 });
  }
  const parsed = crmAction.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Dados do lead inválidos." }, { status: 400 });
  const result = await updateCrm(context.workspaceId, parsed.data);
  return Response.json(
    result.error ? { error: result.error } : { ok: true },
    { status: result.status },
  );
}
