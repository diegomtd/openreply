import Link from "next/link";
import { canOperateInbox } from "@/lib/workspace-permissions";
import { redirect } from "next/navigation";
import { LeadCard } from "@/components/crm-lead-card";
import { loadCrmBoard, loadCrmBoardFilterCounts } from "@/lib/crm/store";
import { CRM_BOARD_FILTERS, CRM_LABELS, CRM_STAGES, crmWindow, type CrmBoardFilter, type CrmStage } from "@/lib/crm/policy";
import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";

type Params = Promise<{ conta?: string; etapa?: string; pagina?: string; pendencia?: string }>;
type CrmLinkParams = { account?: string; stage?: CrmStage; filter?: CrmBoardFilter; page?: number };

const filterClass = "rounded-lg border border-border px-3 py-2 aria-[current=page]:bg-accent-soft";

function crmLink({ account, stage, filter, page }: CrmLinkParams) {
  const params = new URLSearchParams();
  if (account) params.set("conta", account);
  if (stage) params.set("etapa", stage);
  if (filter) params.set("pendencia", filter);
  if (page && page > 1) params.set("pagina", String(page));
  return params.size ? "/crm?" + params.toString() : "/crm";
}

function safeInstagramPost(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["www.instagram.com", "instagram.com"].includes(url.hostname)
      ? url.href : null;
  } catch { return null; }
}

export default async function CrmPage({ searchParams }: { searchParams: Params }) {
  const context = await getCurrentWorkspaceContext();
  if (!context) redirect("/login");
  const params = await searchParams;
  const { workspaceId } = context;
  const stage = CRM_STAGES.find((value) => value === params.etapa);
  const [accounts, assignments] = await Promise.all([
    prisma.instagramAccount.findMany({
      where: { workspaceId }, orderBy: { username: "asc" }, select: { id: true, username: true },
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId }, select: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const account = accounts.find((profile) => profile.id === params.conta)?.id;
  const filter = CRM_BOARD_FILTERS.find(({ id }) => id === params.pendencia)?.id;
  const now = new Date();
  const scope = { workspaceId, instagramAccountId: account, stage };
  const [board, filters] = await Promise.all([
    loadCrmBoard({
      ...scope, filter, now,
      page: Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1),
    }),
    loadCrmBoardFilterCounts(scope, now),
  ]);
  const columns = filter ? board.filter((column) => column.total > 0) : board;
  const members = assignments.map(({ user }) => ({
    id: user.id, label: user.name || user.email || "Membro",
  }));
  return (
    <section className="min-w-0 space-y-5" aria-labelledby="crm-title">
      <div>
        <h1 id="crm-title" className="text-2xl font-bold tracking-tight text-foreground">CRM do Direct</h1>
        <p className="mt-1 text-sm text-muted">Organize os interessados, veja de onde vieram e acompanhe o próximo retorno.</p>
      </div>

      <nav aria-label="Contas do Instagram" className="flex flex-wrap gap-2 text-sm">
        <Link href={crmLink({ stage, filter })} aria-current={!account ? "page" : undefined} className={filterClass}>
          Todos os perfis
        </Link>
        {accounts.map((profile) => (
          <Link key={profile.id} href={crmLink({ account: profile.id, stage, filter })}
            aria-current={account === profile.id ? "page" : undefined} className={filterClass}>
            @{profile.username}
          </Link>
        ))}
      </nav>

      {accounts.length > 0 && (
        <nav aria-label="Pendências do CRM" className="flex flex-wrap gap-2 text-sm">
          <Link href={crmLink({ account, stage })} aria-current={!filter ? "page" : undefined} className={filterClass}>
            Todos os leads
          </Link>
          {filters.map((item) => (
            <Link key={item.id} href={crmLink({ account, stage, filter: item.id })}
              aria-current={filter === item.id ? "page" : undefined}
              className={filterClass + " inline-flex items-center gap-2"}>
              {item.label}
              <span className="rounded bg-surface-hover px-1.5 py-0.5 text-xs tabular-nums text-muted">{item.total}</span>
            </Link>
          ))}
        </nav>
      )}

      {accounts.length === 0 ? (
        <p className="panel p-4 text-sm text-muted">
          Conecte o Instagram em <Link className="text-accent underline" href="/settings">Configurações</Link> para receber leads.
        </p>
      ) : (
        <>
          {stage && <Link className="text-sm text-accent hover:underline" href={crmLink({ account, filter })}>Ver todas as etapas</Link>}
          {columns.every((column) => column.total === 0) ? (
            <p className="panel p-4 text-sm text-muted">
              {filter ? (
                <>
                  Nenhum lead neste filtro.{" "}
                  <Link className="text-accent underline" href={crmLink({ account, stage })}>Limpar filtro</Link>.
                </>
              ) : (
                <>
                  Os leads aparecem depois de uma interação. Você também pode adicionar alguém pela tela de{" "}
                  <Link className="text-accent underline" href="/contacts">Contatos</Link>.
                </>
              )}
            </p>
          ) : (
            <div className={stage
              ? "grid grid-cols-1 gap-3"
              : "grid min-w-0 grid-cols-1 gap-3 pb-3 sm:grid-cols-2 xl:grid-flow-col xl:auto-cols-[minmax(17rem,1fr)] xl:grid-cols-none xl:overflow-x-auto"}>
              {columns.map((column) => (
                <section key={column.stage} className="panel min-w-0 space-y-3 p-3" aria-label={CRM_LABELS[column.stage]}>
                  <header className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">{CRM_LABELS[column.stage]}</h2>
                    <span className="rounded bg-surface-hover px-2 py-1 text-xs text-muted">{column.total}</span>
                  </header>
                  <div className={stage ? "grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" : "space-y-3"}>
                    {column.contacts.map((contact) => {
                      const source = contact.sourceAutomation;
                      const window = crmWindow(contact.lastInboundMessageAt, now);
                      const followUp = contact.crmFollowUps[0];
                      const canLinkPost = contact.sourceMediaId && contact.sourceMediaId === source?.postId;
                      return (
                        <LeadCard key={contact.id} editable={canOperateInbox(context.role)} members={members} lead={{
                          id: contact.id,
                          label: contact.name || (contact.username ? "@" + contact.username : "Contato do Direct"),
                          account: contact.instagramAccount.username,
                          inboxUrl: "/inbox?" + new URLSearchParams({ conta: contact.instagramAccountId, pessoa: contact.igsid }),
                          stage: contact.crmStage,
                          paused: contact.crmPaused,
                          optedOut: contact.optedOut,
                          connected: !contact.instagramAccount.tokenInvalidAt && !contact.instagramAccount.easyConnection,
                          assigneeId: contact.crmAssigneeId,
                          origin: contact.sourceMediaId
                            ? (source?.name ?? "Publicação") + " · " + contact.sourceMediaId
                            : source ? "Campanha " + source.name : null,
                          directOrigin: [
                            contact.inboundAdId ? "Anúncio " + contact.inboundAdId : null,
                            contact.inboundRef ? "Link " + contact.inboundRef : null,
                          ].filter(Boolean).join(" · ") || null,
                          welcomeSelection: contact.welcomeSelection,
                          postUrl: canLinkPost ? safeInstagramPost(source?.postUrl) : null,
                          windowClosesAt: window.open ? window.closesAt?.toISOString() ?? null : null,
                          followUp: followUp ? { ...followUp, dueAt: followUp.dueAt.toISOString() } : null,
                        }} />
                      );
                    })}
                    {!column.contacts.length && <p className="text-sm text-muted">Nenhum lead nessa etapa.</p>}
                  </div>
                  {!stage && column.pageCount > 1 && (
                    <Link className="text-sm text-accent hover:underline" href={crmLink({ account, stage: column.stage, filter })}>
                      Ver os {column.total} leads
                    </Link>
                  )}
                  {stage && column.pageCount > 1 && (
                    <nav aria-label="Páginas desta etapa" className="flex flex-wrap items-center gap-4 text-sm">
                      {column.page > 1 && <Link className="text-accent" href={crmLink({ account, stage, filter, page: column.page - 1 })}>Anterior</Link>}
                      <span>Página {column.page} de {column.pageCount}</span>
                      {column.page < column.pageCount && <Link className="text-accent" href={crmLink({ account, stage, filter, page: column.page + 1 })}>Próxima</Link>}
                    </nav>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
