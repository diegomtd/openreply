import { retryRelay } from "./actions";
import { prisma } from "@/lib/db/client";
import { accessOrigin } from "@/lib/auth/activation";
import { pilotPlans } from "@/lib/billing/plans";

export async function ActivationSummary() {
  const [pending, approved, sent, active, connected, withContacts, easy, queued, failures] = await Promise.all([
    prisma.pilotApplication.count({ where: { approvedAt: null } }),
    prisma.pilotApplication.count({ where: { approvedAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { sentAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { activatedAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { user: { ownedWorkspaces: { some: { instagramAccounts: { some: {} } } } } } }),
    prisma.pilotApplication.count({ where: { user: { ownedWorkspaces: { some: { contacts: { some: {} } } } } } }),
    prisma.easyInstagramChannel.count(),
    prisma.easyRelayJob.count({ where: { completedAt: null, failedAt: null } }),
    prisma.easyRelayJob.findMany({ where: { failedAt: { not: null } }, take: 20, orderBy: { failedAt: "desc" },
      select: { id: true, failedAt: true, channel: { select: { account: { select: { username: true } } } } } }),

  ]);
  const cost = Number(process.env.ANZOL_EASY_COST_BRL ?? 30);
  const price = Number.isFinite(cost) && cost >= 0 ? cost : 30;
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return <section className="panel space-y-4 rounded-xl p-5">
    <h2 className="text-lg font-semibold">Ativação do piloto</h2>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {[["Em análise ou espera", pending], ["Aprovados", approved], ["Convites enviados", sent], ["Senhas criadas", active],
        ["Instagram conectado", connected], ["Com contatos", withContacts]].map(([label, count]) =>
        <div key={label} className="rounded-lg border border-border p-3"><p className="text-2xl font-semibold">{count}</p><p className="text-xs text-muted">{label}</p></div>)}
    </div>
    <p className="text-sm">{accessOrigin() ? "Resend configurado · entrega a confirmar pelo destinatário" : "E-mail pendente · revisar RESEND_API_KEY, EMAIL_FROM e NEXTAUTH_URL na VPS"}</p>
    <details className="text-sm"><summary className="cursor-pointer text-accent">Custo mensal estimado por conexão</summary>
      <p className="my-2">{easy} perfis Easy cadastrados × {brl(price)} = {brl(easy * price)}. Confira os canais faturados pelo provedor.</p>
      {pilotPlans.map(plan => <p key={plan.id}>{plan.name} {plan.comingSoon ? "(previsão)" : ""} · {brl(plan.monthlyPrice)} menos {plan.comingSoon ? "duas conexões" : "uma conexão"} = {brl(plan.monthlyPrice - price * (plan.comingSoon ? 2 : 1))}</p>)}
      <p className="mt-2 text-muted">Simulação antes de impostos, suporte, servidor e tarifas da Meta. Ajuste ANZOL_EASY_COST_BRL conforme a fatura.</p>
    </details>
    <div id="fila-easy" className="text-sm">
      <strong>EasyCoexistence</strong> · {queued} eventos em processamento ou espera
      {failures.length > 0 && <p className="my-2">Confira a causa nos eventos antes de tentar novamente. Últimas 20 falhas pendentes.</p>}
      {failures.map(job => <form action={retryRelay} key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
        <input type="hidden" name="id" value={job.id} />
        <span>@{job.channel.account.username} · {job.failedAt?.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {job.id.slice(0, 8)}</span>
        <button className="rounded-lg border border-border px-3 py-2">Reprocessar evento</button>
      </form>)}
    </div>
  </section>;
}
