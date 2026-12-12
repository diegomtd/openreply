import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext, canManageWorkspace } from "@/lib/workspace-access";
import { canConnectEasyInstagram, createEasyOnboarding, easyCallbackOrigin } from "@/lib/easy-instagram/connections";

export async function POST() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return Response.json({ error: "Entre no Anzol." }, { status: 401 });
  if (!canManageWorkspace(context.role)) return Response.json({ error: "A conexão requer um administrador." }, { status: 403 });
  const workspace = await prisma.workspace.findUnique({
    where: { id: context.workspaceId },
    select: { commercialPlan: true, _count: { select: { instagramAccounts: true } } },
  });
  if (workspace?.commercialPlan && workspace._count.instagramAccounts > 0) {
    return Response.json({ error: "Este plano inclui um perfil. Para trocar ou reconectar, fale com a equipe do Anzol." }, { status: 409 });
  }
  const origin = easyCallbackOrigin();
  if (!origin || !(await canConnectEasyInstagram(context.workspaceId))) {
    return Response.json({ error: "A EasyCoexistence está indisponível neste workspace." }, { status: 503 });
  }
  try {
    return Response.json({ url: await createEasyOnboarding(context.workspaceId, context.userId, origin) });
  } catch {
    return Response.json({ error: "A EasyCoexistence não abriu a sessão de conexão. Confira a chave e o plano da conta." }, { status: 502 });
  }
}
