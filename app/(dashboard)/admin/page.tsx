import { ActivationSummary } from "./activation-summary";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@/app/generated/prisma/client";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { PLATFORM_FEATURES } from "@/lib/platform/features";
import { instagramPlanIds, pilotPlanLabel } from "@/lib/billing/plans";
import { OFFER_AUDIENCES } from "@/lib/platform/offers";
import { auditActorLabels, auditSearch, auditWhere } from "@/lib/platform/audit-query";
import { deliveryIssue, deliveryIssueFilters } from "@/lib/platform/delivery-issues";
import { WORKSPACE_ROLE_LABELS as roleLabels, WORKSPACE_TEAM_ROLES } from "@/lib/workspace-permissions";
import { hasPlatformAccess } from "@/lib/platform/access";
import { readPlatformWorker } from "@/lib/platform/worker";
import {
  changePlatformMemberRole,
  changePlatformWorkspacePlan,
  changePlatformOfferStatus,
  changePlatformUserName,
  changePlatformUserStatus, approvePilot, sendUserRecovery,
  createPlatformOffer,
  changePlatformFeature,
} from "./actions";

const PAGE_SIZE = 20;
const field = "min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2 text-sm";
const button = "rounded-lg border border-border px-3 py-2 text-sm font-medium hover:border-accent";
const statuses: Record<string, string> = {
  saved: "Alteração registrada.",
  sent: "O serviço de e-mail aceitou o link. Ele vale por 30 minutos.",
  exists: "Cadastro já existente ou alterado. Confira o usuário e o plano antes de tentar novamente.",
  multiple: "Os planos comerciais incluem um perfil. Revise as conexões desta empresa antes de trocar o plano.",
  mailOffline: "Confira o remetente, a chave do Resend e o domínio HTTPS antes de aprovar.",
  unavailable: "Envio indisponível. Confira o cadastro e reenvie o acesso.",
  limited: "Espere um minuto antes de reenviar.",
  invalid: "Confira os campos, o link e o período informado.",
  protected: "A conta ou o vínculo escolhido tem acesso protegido.",
  changed: "O registro mudou ou saiu do período permitido. Confira o estado atual.",
};
const auditLabels: Record<string, string> = {
  "easy.retried": "Reprocessamento da Easy",
  "pilot.approved": "Piloto aprovado",
  "pilot.email": "Convite de ativação",
  "user.recovery": "Recuperação de acesso",
  "user.name.updated": "Nome editado",
  "user.suspended": "Acesso suspenso",
  "user.resumed": "Acesso reativado",
  "member.role.changed": "Papel alterado",
  "member.added": "Membro adicionado",
  "member.removed": "Membro removido",
  "member.direct_access.created": "Acesso direto criado",
  "invitation.created": "Convite criado",
  "invitation.accepted": "Convite aceito",
  "invitation.revoked": "Convite revogado",
  "offer.created": "Rascunho de oferta criado",
  "offer.published": "Oferta publicada",
  "offer.paused": "Oferta pausada",
  "audit.exported": "Auditoria exportada",
  "feature.changed": "Liberação de recurso alterada",
  "workspace.plan.changed": "Plano do workspace alterado",
  "instagram.easy.connected": "Instagram conectado pela EasyCoexistence",
};
const dmReasons = [
  ["FAILED", "Falha de envio", "Revise a conexão e o erro do provedor antes de tentar novamente."],
  ["SKIPPED_RATE_LIMIT", "Limite de envio", "Revise o ritmo de disparo e aguarde a liberação da conta."],
  ["SKIPPED_PLAN_LIMIT", "Limite de uso", "Confira o consumo do workspace."],
  ["SKIPPED_OPTED_OUT", "Descadastro", "A automação respeitou a escolha do contato."],
  ["SKIPPED_COOLDOWN", "Intervalo de envio", "A automação respeitou o intervalo configurado."],
] as const;
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});

function dateLabel(date: Date | null) {
  return date ? dateFormat.format(date) : "—";
}

export default async function PlatformAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getCurrentUserId();
  if (!hasPlatformAccess(viewer)) notFound();

  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const workspaceFilter = typeof params.workspace === "string" ? params.workspace.slice(0, 150) : "";
  const requestedPage = Number(params.page);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(100_000, requestedPage)) : 1;
  const requestedPilotPage = Number(params.pilotPage);
  const pilotPage = Number.isSafeInteger(requestedPilotPage) ? Math.max(1, Math.min(100_000, requestedPilotPage)) : 1;
  const now = new Date();
  const pastDay = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const workspaceScope = workspaceFilter ? { workspaceId: workspaceFilter } : {};
  const auditFilters = auditSearch(params);
  const issues = deliveryIssueFilters.map(([value]) => value);
  const issueFilter = issues.find((value) => value === params.issue);
  const hashForAudit = new URLSearchParams(Object.entries(auditFilters).filter(([, value]) => value)).toString();
  const userWhere: Prisma.UserWhereInput = {
    ...(workspaceFilter ? { workspaceMembers: { some: { workspaceId: workspaceFilter } } } : {}),
    ...(q ? {
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
      ],
    } : {}),
  };
  const [
    users, userCount, totalUsers, suspendedUsers, workspaceCount, workspaces, accounts,
    dmGroups, webhookFailures, recentIncidents, failedDeliveries, audit, offers, worker, activeCampaigns, features,
    applications, applicationCount,
  ] = await Promise.all([
    prisma.user.findMany({
      where: userWhere, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: {
        id: true, name: true, email: true, suspendedAt: true, emailVerified: true,
        workspaceMembers: {
          where: workspaceScope,
          orderBy: { createdAt: "asc" },
          select: { id: true, role: true, workspace: { select: { id: true, name: true, ownerId: true } } },
        },
      },
    }),
    prisma.user.count({ where: userWhere }),
    prisma.user.count(),
    prisma.user.count({ where: { suspendedAt: { not: null } } }),
    prisma.workspace.count(),
    prisma.workspace.findMany({
      where: workspaceFilter ? { id: workspaceFilter } : {},
      orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 30,
      select: {
        id: true, name: true, dmsSentThisPeriod: true, commercialPlan: true,
        _count: { select: { members: true, instagramAccounts: true, automations: true } },
      },
    }),
    prisma.instagramAccount.findMany({
      where: workspaceScope,
      orderBy: [{ tokenInvalidAt: { sort: "desc", nulls: "last" } }, { connectedAt: "desc" }],
      take: 40,
      select: {
        id: true, username: true, tokenInvalidAt: true, tokenExpiresAt: true, webhookSubscribed: true,
        workspace: { select: { id: true, name: true } },
        easyConnection: { select: { lastEventAt: true } },
      },
    }),
    prisma.dmLog.groupBy({
      by: ["status"], where: { ...workspaceScope, updatedAt: { gte: pastDay } }, _count: { _all: true },
    }),
    prisma.webhookEvent.count({ where: { ...workspaceScope, status: "FAILED", createdAt: { gte: pastDay } } }),
    prisma.operationalEvent.findMany({
      where: { ...workspaceScope, level: { in: ["WARNING", "ERROR"] }, createdAt: { gte: pastDay } },
      orderBy: { createdAt: "desc" }, take: 20,
      select: { id: true, source: true, level: true, createdAt: true, resolvedAt: true, workspace: { select: { name: true } } },
    }),
    prisma.dmLog.findMany({
      where: {
        ...workspaceScope, status: issueFilter ?? "FAILED", updatedAt: { gte: pastDay },
      },
      orderBy: { updatedAt: "desc" }, take: 25,
      select: {
        id: true, status: true, errorMessage: true, updatedAt: true,
        automation: { select: { name: true } }, instagramAccount: { select: { username: true } },
        workspace: { select: { name: true } },
      },
    }),
    auditWhere(auditFilters).then((where) => prisma.platformAuditEvent.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
    })),
    prisma.platformOffer.findMany({
      where: workspaceFilter ? { OR: [{ workspaceId: workspaceFilter }, { workspaceId: null }] } : {},
      orderBy: { createdAt: "desc" }, take: 30,
      select: {
        id: true, title: true, message: true, startsAt: true, endsAt: true, enabled: true, audience: true,
        workspace: { select: { name: true } },
        _count: { select: { activity: true } },
      },
    }),
    readPlatformWorker(),
    prisma.automation.count({ where: { ...workspaceScope, isActive: true } }),
    prisma.platformFeature.findMany({ include: { overrides: { where: { workspaceId: workspaceFilter } } } }),
    prisma.pilotApplication.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { user: { select: { ownedWorkspaces: {
        select: { _count: { select: { instagramAccounts: true, automations: true, contacts: true } } },
      } } } },
      skip: (pilotPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.pilotApplication.count(),
  ]);
  const offerActions = offers.length ? await prisma.platformOfferActivity.groupBy({
    by: ["offerId"],
    where: { offerId: { in: offers.map((offer) => offer.id) } },
    _count: { clickedAt: true, goalReachedAt: true },
  }) : [];
  const operatorNames = await auditActorLabels(audit);
  const resultsByOffer = new Map(offerActions.map((entry) => [entry.offerId, entry._count]));
  const dmCount = (status: string) => dmGroups.find((group) => group.status === status)?._count._all ?? 0;
  const pages = Math.max(1, Math.ceil(userCount / PAGE_SIZE));
  const pager = (next: number) => ({
    pathname: "/admin",
    query: { ...(q ? { q } : {}), ...(workspaceFilter ? { workspace: workspaceFilter } : {}), page: next },
    hash: "usuarios",
  });
  const pilotPages = Math.max(1, Math.ceil(applicationCount / PAGE_SIZE));
  const pilotPager = (next: number) => ({
    pathname: "/admin",
    query: { q: q || undefined, workspace: workspaceFilter || undefined, page, pilotPage: next },
    hash: "inscricoes-piloto",
  });
  const result = typeof params.result === "string" ? statuses[params.result] : null;
  const kpis = [
    ["Usuários", totalUsers, suspendedUsers + " suspensos"],
    ["Workspaces", workspaceCount, workspaceFilter ? "Painel filtrado" : null],
    ["Automações ativas", activeCampaigns, null],
    ["DMs de campanha", dmCount("SENT"), "Últimas 24 h"],
    ["Webhooks com falha", webhookFailures, "Últimas 24 h"],
    ["Worker de envios", worker ? (worker.healthy ? "Ativo" : "Sem batimento") : "Indisponível", null],
  ] as const;
  const searchForm = (id: string) => (
    <form action="/admin" className="flex flex-wrap gap-2">
      <label htmlFor={id} className="sr-only">Buscar por nome ou e-mail</label>
      <input className={field} id={id} name="q" defaultValue={q} placeholder="Nome ou e-mail" />
      <label htmlFor={id + "-workspace"} className="sr-only">ID do workspace</label>
      <input className={field} id={id + "-workspace"} name="workspace" defaultValue={workspaceFilter} placeholder="ID do workspace" />
      <button className={button}>Filtrar</button>
      {(q || workspaceFilter) && <Link href="/admin" className={button}>Limpar filtros</Link>}
    </form>
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Admin do Anzol</h1>
        <nav aria-label="Seções da administração" className="mt-3 flex flex-wrap gap-3 text-sm text-accent">
          <a href="#usuarios">Usuários</a><a href="#workspaces">Workspaces</a><a href="#conexoes">Conexões e falhas</a><a href="#ofertas">Ofertas</a><a href="#inscricoes-piloto">Inscrições do piloto</a><a href="#recursos">Liberação de recursos</a><a href="#auditoria">Auditoria</a>
        </nav>
      </header>
      {result && <p role="status" className="rounded-lg border border-accent/30 bg-accent-soft p-3 text-sm">{result}</p>}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map(([label, value, caption]) => (
          <div key={label} className="panel rounded-xl p-4">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-1 text-xl font-semibold">{value}</dd>
            {caption && <dd className="mt-1 text-xs text-muted">{caption}</dd>}
          </div>
        ))}
      </dl>

      <ActivationSummary />
      <section id="inscricoes-piloto" className="panel scroll-mt-4 space-y-3 rounded-xl p-4 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">Inscrições do piloto</h2>
          <p className="text-sm text-muted">Total de inscrições na página de vendas · {applicationCount}</p>
        </div>
        <ul className="divide-y divide-border text-sm">
          {applications.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0 break-words">
                <p className="font-medium">@{item.instagramUsername} · {pilotPlanLabel(item.requestedPlan)}</p>
                <a className="text-accent hover:underline" href={`mailto:${item.email}`}>{item.email}</a>
              </div>
              <div className="text-sm text-muted">
                {item.activatedAt ? "Senha criada" : item.sentAt ? "Convite enviado" : item.approvedAt ? "Aprovado · envio pendente" : item.requestedPlan === "OPERACAO" ? "Lista de espera" : "Aguardando análise"}
                {item.user?.ownedWorkspaces.map(({ _count }, index) => (
                  <p key={index}>{_count.instagramAccounts} perfis · {_count.automations} campanhas locais · {_count.contacts} contatos</p>
                ))}
              </div>
              {!item.activatedAt && (item.requestedPlan === "ESSENCIAL" || item.requestedPlan === "VENDAS") &&
                <form action={approvePilot}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="plan" value={item.requestedPlan} />
                  <button className={button}>{item.approvedAt ? "Reenviar convite" : "Aprovar e enviar acesso"}</button>
                </form>}
              <time className="text-xs text-muted" dateTime={item.createdAt.toISOString()}>{dateLabel(item.createdAt)}</time>
            </li>
          ))}
          {!applications.length && <li className="py-3 text-muted">Nenhuma inscrição nesta página.</li>}
        </ul>
        {(pilotPage > 1 || pilotPages > 1) && (
          <nav aria-label="Páginas de inscrições" className="flex flex-wrap items-center gap-3 text-sm">
            {pilotPage > 1 && <Link className={button} href={pilotPager(Math.min(pilotPage - 1, pilotPages))}>Anterior</Link>}
            <span>Página {pilotPage} de {pilotPages}</span>
            {pilotPage < pilotPages && <Link className={button} href={pilotPager(pilotPage + 1)}>Próxima</Link>}
          </nav>
        )}
      </section>

      <section id="usuarios" className="panel scroll-mt-4 space-y-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Usuários</h2>
        {searchForm("admin-user-search")}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead className="text-muted"><tr><th className="p-2">Conta</th><th className="p-2">Workspaces e papéis</th><th className="p-2">Acesso</th></tr></thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-t border-border align-top">
                  <td className="space-y-2 p-2">
                    <p className="break-all font-medium">{user.email ?? user.id}</p>
                    <form action={changePlatformUserName} className="flex flex-wrap gap-2">
                      <input type="hidden" name="userId" value={user.id} />
                      <input className={field} name="name" aria-label="Nome da conta" maxLength={100} defaultValue={user.name ?? ""} placeholder="Nome" />
                      <button className={button}>Salvar nome</button>
                    </form>
                  </td>
                  <td className="space-y-2 p-2">
                    {user.workspaceMembers.map((membership) => (
                      <div key={membership.id} className="rounded-lg border border-border p-2">
                        <Link className="text-accent" href={{ pathname: "/admin", query: { workspace: membership.workspace.id } }}>{membership.workspace.name}</Link>
                        {membership.role === "OWNER" || membership.workspace.ownerId === user.id ? (
                          <p className="text-muted">{roleLabels.OWNER}</p>
                        ) : (
                          <form action={changePlatformMemberRole} className="mt-1 flex flex-wrap gap-2">
                            <input type="hidden" name="memberId" value={membership.id} />
                            <input type="hidden" name="from" value={membership.role} />
                            <select className={field} name="role" aria-label="Papel no workspace" defaultValue={membership.role}>
                              {WORKSPACE_TEAM_ROLES.map((role) => <option value={role} key={role}>{roleLabels[role]}</option>)}
                            </select>
                            <button className={button}>Salvar papel</button>
                          </form>
                        )}
                      </div>
                    ))}
                    {!user.workspaceMembers.length && <p className="text-muted">Sem workspace</p>}
                  </td>
                  <td className="space-y-2 p-2">
                    <p>{user.suspendedAt ? "Suspenso" : "Ativo"} · {user.emailVerified ? "E-mail verificado" : "Verificação pendente"}</p>
                    {!user.suspendedAt && user.email && !hasPlatformAccess(user.id) &&
                      <form action={sendUserRecovery}><input type="hidden" name="userId" value={user.id} />
                        <button className={button}>Enviar link de senha</button></form>}
                    {hasPlatformAccess(user.id) ? <p className="text-muted">Admin da plataforma</p> : (
                      <form action={changePlatformUserStatus}>
                        <input type="hidden" name="userId" value={user.id} />
                        <input type="hidden" name="change" value={user.suspendedAt ? "resume" : "suspend"} />
                        <button className={button}>{user.suspendedAt ? "Reativar acesso" : "Suspender acesso"}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!users.length && <p className="text-sm text-muted">Nenhum usuário neste filtro.</p>}
        <div className="flex flex-wrap gap-3 text-sm text-muted">
          <span>{userCount} contas · página {page} de {pages}</span>
          {page > 1 && <Link className="text-accent" href={pager(page - 1)}>Anterior</Link>}
          {page < pages && <Link className="text-accent" href={pager(page + 1)}>Próxima</Link>}
        </div>
      </section>

      <section id="workspaces" className="panel scroll-mt-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Workspaces</h2>
        <p className="mt-1 text-xs text-muted">{workspaceFilter ? "Workspace selecionado" : "Até 30 workspaces recentes"}</p>
        <ul className="mt-3 divide-y divide-border text-sm">
          {workspaces.map((workspace) => (
            <li key={workspace.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <Link className="font-medium text-accent" href={{ pathname: "/admin", query: { workspace: workspace.id } }}>{workspace.name}</Link>
                <p className="break-all text-xs text-muted">{workspace.id}</p>
              </div>
              <p className="text-muted">{workspace._count.members} membros · {workspace._count.instagramAccounts} perfis · {workspace._count.automations} automações · {workspace.dmsSentThisPeriod} DMs no período de uso</p>
              <form action={changePlatformWorkspacePlan} className="mt-2 flex flex-wrap items-end gap-2">
                <input name="workspaceId" type="hidden" value={workspace.id} />
                <label className="grid gap-1">Plano de Instagram
                  <select name="plan" defaultValue={workspace.commercialPlan ?? "PILOTO"} className={field}>
                    <option value="PILOTO">Piloto inicial</option>
                    {instagramPlanIds.map((id) => <option key={id} value={id}>{pilotPlanLabel(id)}</option>)}
                  </select>
                </label>
                <button className={button}>Salvar plano</button>
              </form>
            </li>
          ))}
          {!workspaces.length && <li className="py-3 text-muted">Nenhum workspace neste filtro.</li>}
        </ul>
      </section>

      <section id="conexoes" className="panel scroll-mt-4 space-y-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Conexões e falhas</h2>
        <ul className="divide-y divide-border text-sm">
          {accounts.map((account) => {
            const status = account.easyConnection ? (account.webhookSubscribed ? "EasyCoexistence · webhook ativo" : "EasyCoexistence · webhook pendente")
              : account.tokenInvalidAt ? "Token recusado · reconectar"
              : account.tokenExpiresAt && account.tokenExpiresAt <= now ? "Token expirado · reconectar"
                : !account.webhookSubscribed ? "Sem webhook confirmado · revisar assinatura"
                  : "Conectado";
            return (
              <li key={account.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>@{account.username} · <Link className="text-accent" href={{ pathname: "/admin", query: { workspace: account.workspace.id }, hash: "conexoes" }}>{account.workspace.name}</Link></span>
                <span className="text-muted">{status}{account.easyConnection?.lastEventAt && " · " + dateLabel(account.easyConnection.lastEventAt)}</span>
              </li>
            );
          })}
          {!accounts.length && <li className="py-2 text-muted">Nenhum perfil conectado neste filtro.</li>}
        </ul>
        {worker?.counts && (
          <p className="rounded-lg border border-border px-3 py-2 text-sm">
            Fila · {worker.counts.waiting} aguardando · {worker.counts.active} em processamento · {worker.counts.delayed} agendados · {worker.counts.failed} com falha
          </p>
        )}
        <h3 className="text-sm font-semibold">Envios nas últimas 24 h</h3>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {dmReasons.map(([status, label, advice]) => (
            <li key={status} className="rounded-lg border border-border p-3">
              <p className="font-medium">{label} · {dmCount(status)}</p><p className="mt-1 text-muted">{advice}</p>
            </li>
          ))}
        </ul>
        <h3 className="text-sm font-semibold">Diagnóstico por envio</h3>
        <form action="/admin#conexoes" className="flex flex-wrap gap-2">
          <input type="hidden" name="workspace" value={workspaceFilter} />
          <select name="issue" aria-label="Motivo do envio" className={field} defaultValue={issueFilter ?? "FAILED"}>
            {deliveryIssueFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button className={button}>Ver registros</button>
        </form>
        <ul className="divide-y divide-border text-sm">
          {failedDeliveries.map((log) => {
            const issue = deliveryIssue(log.status, log.errorMessage);
            return <li className="space-y-1 py-2" key={log.id}>
              <p className="font-medium">{log.automation.name} · @{log.instagramAccount.username} · {log.workspace.name}</p>
              <p className="text-muted">{issue.stage} · {issue.reason} · {dateLabel(log.updatedAt)}</p>
              <p className="break-all text-xs text-muted">{log.id}</p>
            </li>;
          })}
          {!failedDeliveries.length && <li className="py-2 text-muted">Nenhum envio neste filtro nas últimas 24 h.</li>}
        </ul>
        <h3 className="text-sm font-semibold">Incidentes recentes</h3>
        <ul className="divide-y divide-border text-sm">
          {recentIncidents.map((incident) => (
            <li className="flex flex-wrap justify-between gap-2 py-2" key={incident.id}>
              <span>{incident.workspace?.name ?? "Plataforma"} · {incident.source} · {incident.level}</span>
              <span className="text-muted">{dateLabel(incident.createdAt)} · {incident.resolvedAt ? "Resolvido" : "Em aberto"} · {incident.id}</span>
            </li>
          ))}
          {!recentIncidents.length && <li className="py-2 text-muted">Nenhum alerta operacional nas últimas 24 h.</li>}
        </ul>
      </section>

      <section id="ofertas" className="panel scroll-mt-4 space-y-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Ofertas no painel</h2>
        <form action={createPlatformOffer} className="grid items-end gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Título<input className={field} name="title" maxLength={100} required /></label>
          <label className="grid gap-1 text-sm">Link opcional<input className={field} name="href" maxLength={500} placeholder="https://…" /></label>
          <label className="grid gap-1 text-sm sm:col-span-2">Mensagem<textarea className={field} name="message" maxLength={400} rows={3} required /></label>
          <label className="grid gap-1 text-sm">Início · horário de Brasília<input className={field} type="datetime-local" name="startsAt" required /></label>
          <label className="grid gap-1 text-sm">Fim · horário de Brasília<input className={field} type="datetime-local" name="endsAt" required /></label>
          <label className="grid gap-1 text-sm">ID do workspace<input className={field} name="workspaceId" maxLength={150} defaultValue={workspaceFilter} placeholder="Vazio para todos os workspaces" /></label>
          <label className="grid gap-1 text-sm">Público
            <select className={field} name="audience">
              {Object.entries(OFFER_AUDIENCES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <button className="btn-primary justify-self-start">Salvar rascunho</button>
        </form>
        <ul className="divide-y divide-border text-sm">
          {offers.map((offer) => (
            <li key={offer.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="max-w-xl">
                <p className="font-medium">{offer.title}</p>
                <p className="mt-1 text-muted">{offer.message}</p>
                <p className="mt-1 text-xs text-muted">{OFFER_AUDIENCES[offer.audience]} · {offer._count.activity} pessoas alcançadas · {resultsByOffer.get(offer.id)?.clickedAt ?? 0} cliques únicos{offer.audience !== "ALL" && " · " + (resultsByOffer.get(offer.id)?.goalReachedAt ?? 0) + " metas atingidas"}</p>
                <p className="mt-1 text-xs text-muted">
                  {offer.workspace?.name ?? "Todos os workspaces"} · {dateLabel(offer.startsAt)} – {dateLabel(offer.endsAt)} · {offer.endsAt <= now ? "Encerrada" : !offer.enabled ? "Pausada ou rascunho" : offer.startsAt > now ? "Agendada" : "Em exibição"}
                </p>
              </div>
              {(offer.enabled || offer.endsAt > now) && (
                <form action={changePlatformOfferStatus}>
                  <input type="hidden" name="offerId" value={offer.id} />
                  <input type="hidden" name="change" value={offer.enabled ? "pause" : "publish"} />
                  <button className={button}>{offer.enabled ? "Pausar" : "Publicar"}</button>
                </form>
              )}
            </li>
          ))}
          {!offers.length && <li className="py-3 text-muted">Nenhuma oferta neste filtro.</li>}
        </ul>
      </section>

      <section id="recursos" className="panel scroll-mt-4 space-y-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Liberação de recursos</h2>
        {Object.entries(PLATFORM_FEATURES).map(([key, label]) => {
          const feature = features.find((feature) => feature.key === key);
          const override = feature?.overrides[0];
          return <div className="grid gap-3 rounded-lg border border-border p-3" key={key}>
            <p className="text-sm font-medium">{label}</p>
            <form action={changePlatformFeature} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="key" value={key} />
              <label className="grid gap-1 text-sm">Estado geral
                <select name="state" className={field} defaultValue={feature?.enabled === false ? "off" : "on"}>
                  <option value="on">Liberado</option><option value="off">Pausado</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">% dos workspaces<input name="percent" type="number" min={0} max={100} className={field} required defaultValue={feature?.percent ?? 100} /></label>
              <button className={button}>Salvar liberação</button>
            </form>
            <form action={changePlatformFeature} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="key" value={key} />
              <label className="grid gap-1 text-sm">ID do workspace<input name="workspaceId" className={field} required defaultValue={workspaceFilter} /></label>
              <label className="grid gap-1 text-sm">Acesso do workspace
                <select name="state" className={field} defaultValue={!override ? "inherit" : override.enabled ? "on" : "off"}>
                  <option value="inherit">Usar regra geral</option><option value="on">Liberar</option><option value="off">Bloquear</option>
                </select>
              </label>
              <button className={button}>Salvar acesso do workspace</button>
            </form>
          </div>;
        })}
      </section>
      <section id="auditoria" className="panel scroll-mt-4 rounded-xl p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Auditoria</h2>
        <form action="/admin#auditoria" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="workspace" value={auditFilters.workspace} />
          <label className="grid gap-1 text-sm">Operador<input className={field} name="actor" defaultValue={auditFilters.actor} placeholder="Nome, ID ou e-mail" /></label>
          <label className="grid gap-1 text-sm">Ação<input className={field} name="action" defaultValue={auditFilters.action} placeholder="Alteração de papel" list="audit-actions" /></label>
          <datalist id="audit-actions">{Object.entries(auditLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</datalist>
          <label className="grid gap-1 text-sm">De<input className={field} type="date" name="from" defaultValue={auditFilters.from} /></label>
          <label className="grid gap-1 text-sm">Até<input className={field} type="date" name="to" defaultValue={auditFilters.to} /></label>
          <button className={button}>Buscar</button>
          <a className={button} href={"/api/admin/audit/export" + (hashForAudit ? "?" + hashForAudit : "")}>Exportar CSV</a>
        </form>
        <ul className="mt-3 divide-y divide-border text-sm">
          {audit.map((entry) => (
            <li key={entry.id} className="break-words py-3">
              <p className="font-medium">{auditLabels[entry.action] ?? entry.action} · {dateLabel(entry.createdAt)}</p>
              <p className="mt-1 text-xs text-muted">Operador {operatorNames.get(entry.actorUserId) ?? entry.actorUserId} · Registro {entry.subjectId}{entry.workspaceId && " · Workspace " + entry.workspaceId}{entry.detail && " · " + entry.detail}</p>
            </li>
          ))}
          {!audit.length && <li className="py-3 text-muted">Nenhuma alteração registrada neste filtro.</li>}
        </ul>
      </section>
    </div>
  );
}
