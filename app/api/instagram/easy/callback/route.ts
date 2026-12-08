import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceContext, canManageWorkspace } from "@/lib/workspace-access";
import { connectSessionId } from "@/lib/easy-instagram/client";
import { canConnectEasyInstagram, completeEasyOnboarding, easyCallbackOrigin } from "@/lib/easy-instagram/connections";

export async function GET(request: NextRequest) {
  const origin = easyCallbackOrigin();
  if (!origin) return new Response(null, { status: 503 });
  const redirect = (code: string) => NextResponse.redirect(new URL("/settings?easy-instagram=" + code, origin));
  const context = await getCurrentWorkspaceContext();
  if (!context || !canManageWorkspace(context.role) || !(await canConnectEasyInstagram(context.workspaceId))) {
    return redirect("invalid_session");
  }
  if (request.nextUrl.searchParams.get("status") === "cancelled") return redirect("cancelled");
  const id = connectSessionId.safeParse(request.nextUrl.searchParams.get("session"));
  if (!id.success) return redirect("invalid_session");
  try {
    const status = await completeEasyOnboarding({
      sessionId: id.data, workspaceId: context.workspaceId, userId: context.userId, origin,
    });
    return redirect(status);
  } catch {
    return redirect("error");
  }
}
