import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getWelcomeConfiguration, setWelcomeConfiguration } from "@/lib/instagram/welcome-config";
import { welcomeFlowSchema } from "@/lib/instagram/welcome";
import { canManageWorkspace, getCurrentWorkspaceContext } from "@/lib/workspace-access";

const accountReference = z.string().trim().min(1).max(180);

const unavailable = () => NextResponse.json({ error: "Perfil indisponível." }, { status: 404 });
const forbidden = (signedIn: boolean) => NextResponse.json(
  { error: "Esta função requer acesso de administrador do workspace." },
  { status: signedIn ? 403 : 401 }
);

export async function GET(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context || !canManageWorkspace(context.role)) return forbidden(Boolean(context));
  const ref = accountReference.safeParse(request.nextUrl.searchParams.get("conta"));
  if (!ref.success) return unavailable();
  const account = await getWelcomeConfiguration(context.workspaceId, ref.data);
  return account ? NextResponse.json(account) : unavailable();
}

const input = z.strictObject({ accountId: accountReference, flow: welcomeFlowSchema });

export async function PATCH(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context || !canManageWorkspace(context.role)) return forbidden(Boolean(context));
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Informe a mensagem e de uma a três opções válidas." },
      { status: 400 }
    );
  }
  const { accountId, flow } = parsed.data;
  const updated = await setWelcomeConfiguration(context.workspaceId, accountId, flow, context.userId);
  if (!updated && flow.enabled) return NextResponse.json({
    error: "Confira o perfil e o plano. Boas-vindas no Direct exigem o Vendas. Na conexão Easy, configure o fluxo pela EasyCoexistence.",
  }, { status: 403 });
  return updated ? NextResponse.json({ flow }) : unavailable();
}
