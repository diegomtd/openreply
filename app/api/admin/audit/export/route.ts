import { NextRequest } from "next/server";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { hasPlatformAccess } from "@/lib/platform/access";
import { auditActorLabels, auditSearch, auditWhere, csvCell } from "@/lib/platform/audit-query";
import { auditPlatformAction } from "@/lib/platform/audit";

export async function GET(request: NextRequest) {
  const operatorId = await getCurrentUserId();
  if (!operatorId || !hasPlatformAccess(operatorId)) return new Response(null, { status: 404 });
  const filters = auditSearch(Object.fromEntries(request.nextUrl.searchParams));
  const where = await auditWhere(filters);
  const max = 5000;
  const events = await prisma.platformAuditEvent.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: max + 1,
  });
  if (events.length > max) {
    return Response.json({ error: "Selecione um período menor para exportar até 5.000 eventos por arquivo." }, { status: 422 });
  }
  const labels = await auditActorLabels(events);
  const columns = ["Data UTC", "Operador", "ID do operador", "Workspace", "Registro", "Ação", "Detalhe"];
  const csv = [columns, ...events.map((event) => [
    event.createdAt.toISOString(), labels.get(event.actorUserId) ?? event.actorUserId, event.actorUserId,
    event.workspaceId ?? "", event.subjectId, event.action, event.detail ?? "",
  ])].map((row) => row.map(csvCell).join(",")).join("\r\n");
  await auditPlatformAction(prisma, {
    actorUserId: operatorId, workspaceId: filters.workspace || null, subjectId: operatorId,
    action: "audit.exported", detail: String(events.length) + " eventos",
  });
  return new Response("\ufeff" + csv + "\r\n", { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="anzol-auditoria.csv"',
    "Cache-Control": "private, no-store",
  } });
}
