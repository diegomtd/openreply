import { prisma } from "@/lib/db/client";
import { accessOrigin } from "@/lib/auth/activation";
import { pilotPlans } from "@/lib/billing/plans";

export async function ActivationSummary() {
  const [pending, approved, sent, active, connected, withContacts, easy] = await Promise.all([
    prisma.pilotApplication.count({ where: { approvedAt: null } }),
    prisma.pilotApplication.count({ where: { approvedAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { sentAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { activatedAt: { not: null } } }),
    prisma.pilotApplication.count({ where: { user: { ownedWorkspaces: { some: { instagramAccounts: { some: {} } } } } } }),
    prisma.pilotApplication.count({ where: { user: { ownedWorkspaces: { some: { contacts: { some: {} } } } } } }),
    prisma.easyInstagramChannel.count(),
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
  </section>;
}
