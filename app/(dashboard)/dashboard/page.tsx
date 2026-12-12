"use client";

/**
 * Início
 *
 * Números do mês, gráfico de 7 dias, atividade recente e atalhos. É a tela que
 * responde "está funcionando?" antes de qualquer outra coisa.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import AccountSelect, { type AccountOption } from "@/components/account-select";
import StatCard from "@/components/stat-card";
import StatusBadge from "@/components/status-badge";

/** Atalhos para o que se faz de fato depois de olhar os números. */
const quickActions: { label: string; hint: string; href: string }[] = [
  {
    label: "Nova automação",
    hint: "Comentário ou DM com palavra-chave",
    href: "/campaigns/new",
  },
  {
    label: "Ver contatos",
    hint: "Quem já recebeu o quê",
    href: "/contacts",
  },
  {
    label: "Caixa de entrada",
    hint: "Responder à mão",
    href: "/inbox",
  },
  {
    label: "Registros",
    hint: "Por que não enviou",
    href: "/logs",
  },
];

interface DashboardStats {
  userName: string | null;
  contactsCount: number;
  totalAutomations: number;
  activeAutomations: number;
  dmsSentToday: number;
  dmsSentWeek: number;
  dmsSentMonth: number;
  dmsSkippedMonth: number;
  dmsFailedMonth: number;
  totalDMs: number;
  clicksThisMonth: number;
  totalClicks: number;
  ctrThisMonth: number;
  instagramAccounts: (AccountOption & { easyConnection?: { id: string } | null })[];
  selectedInstagramAccountId: string | null;
  topKeywords: { keyword: string; count: number }[];
  dailyDMs: { date: string; count: number }[];
  recentLogs: Array<{
    id: string;
    commenterName: string | null;
    commentText: string;
    status: string;
    createdAt: string;
    automation: { name: string };
    instagramAccount?: { username: string };
  }>;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState("all");

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedAccountId !== "all") {
      params.set("instagramAccountId", selectedAccountId);
    }

    fetch(`/api/dashboard/stats${params.size ? `?${params}` : ""}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success) setStats(data.data);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedAccountId]);

  function handleAccountChange(accountId: string) {
    setLoading(true);
    setSelectedAccountId(accountId);
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="panel rounded p-5 h-32">
              <div className="w-10 h-10 rounded bg-surface-hover" />
              <div className="mt-4 h-6 w-16 bg-surface-hover rounded" />
              <div className="mt-2 h-4 w-24 bg-surface-hover/60 rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const maxDM = Math.max(...(stats?.dailyDMs.map((d) => d.count) ?? [1]), 1);

  const connectedCount = stats?.instagramAccounts.length ?? 0;

  return (
    <div className="space-y-8">
      {stats && (!connectedCount || !stats.contactsCount) && (
        <section className="panel rounded-xl p-5">
          <p className="text-sm font-semibold text-accent">Primeiros passos no Anzol</p>
          <h2 className="mt-2 text-xl font-semibold">{!connectedCount ? "Conecte seu Instagram profissional" : "Teste a primeira conversa"}</h2>
          <p className="my-3 text-sm text-muted">{!connectedCount
            ? "Autorize o perfil da loja e confira o recebimento de uma mensagem de teste."
            : "Escolha um Reel, defina uma palavra e simule o comentário antes de ativar. Pela Easy, crie a campanha nas configurações."}</p>
          <div className="flex flex-wrap gap-4 text-sm text-accent">
            <Link href="/settings">{!connectedCount ? "Conectar meu perfil" : "Configurar campanha pela Easy"}</Link>
            {stats.instagramAccounts.some((account) => !account.easyConnection) && <Link href="/campaigns/new">Campanha pela Meta direta</Link>}
            <Link href="/crm">Ver oportunidades</Link>
          </div>
        </section>
      )}
      {/* Greeting header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="rotulo flex items-center gap-2">
            <span
              className={`luz ${
                (stats?.dmsFailedMonth ?? 0) > 0 ? "text-warning" : "text-success"
              }`}
            />
            {(stats?.dmsFailedMonth ?? 0) > 0
              ? "Rodando, com falhas para ver"
              : "Tudo rodando"}
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Olá{stats?.userName ? `, ${stats.userName}` : ""}.
          </h1>
          <p className="mt-2 text-sm text-muted">
            {connectedCount} {connectedCount === 1 ? "conta conectada" : "contas conectadas"}
            {" · "}
            {stats?.contactsCount ?? 0}{" "}
            {stats?.contactsCount === 1 ? "contato" : "contatos"}
            {" · "}
            <Link href="/logs" className="text-accent hover:underline">
              Ver atividade
            </Link>
          </p>
        </div>
        {stats && stats.instagramAccounts.length > 1 && (
          <AccountSelect
            accounts={stats.instagramAccounts}
            value={selectedAccountId}
            onChange={handleAccountChange}
          />
        )}
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {/* Todo número leva para a lista que o explica: "4 falhas" só serve se
            der para perguntar quais. */}
        <StatCard
          label="Automações ativas"
          value={stats?.activeAutomations ?? 0}
          href="/campaigns"
        />
        <StatCard
          label="DMs enviados no mês"
          value={stats?.dmsSentMonth ?? 0}
          href="/logs?status=SENT"
        />
        <StatCard
          label="Pulados"
          value={stats?.dmsSkippedMonth ?? 0}
          hint="Bloqueados de propósito"
          href="/logs?status=SKIPPED_ALREADY_SENT"
        />
        <StatCard
          label="Falhas"
          value={stats?.dmsFailedMonth ?? 0}
          // Falha em vermelho, e só quando existe: um número ruim pintado igual
          // a um bom não é lido como ruim.
          tone={(stats?.dmsFailedMonth ?? 0) > 0 ? "alert" : "default"}
          hint={
            (stats?.dmsFailedMonth ?? 0) > 0 ? "Toque para ver o motivo" : undefined
          }
          href="/logs?status=FAILED"
        />
        <StatCard
          label="Cliques"
          value={stats?.clicksThisMonth ?? 0}
          href="/overview"
        />
        <StatCard
          label="CTR"
          value={`${stats?.ctrThisMonth ?? 0}%`}
          hint="Cliques por DM enviado"
          href="/overview"
        />
      </div>

      {/* Chart + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-6 gap-4 sm:gap-6">
        {/* 7-Day Chart */}
        <div className="lg:col-span-3 panel rounded p-4 sm:p-6">
          <div className="mb-6 flex items-baseline justify-between gap-3">
            <h2 className="rotulo">DMs nos últimos 7 dias</h2>
            <span className="font-mono text-xs text-muted tabular-nums">
              {stats?.dmsSentWeek ?? 0} na semana
            </span>
          </div>
          <div className="flex items-end gap-1.5 h-40 sm:gap-2">
            {stats?.dailyDMs.map((day) => (
              <div key={day.date} className="min-w-0 flex-1 h-full flex flex-col items-center gap-2">
                <span className="font-mono text-xs text-muted tabular-nums">{day.count}</span>
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="w-full rounded-md bg-gradient-to-t from-accent/25 to-accent min-h-[4px]"
                    style={{ height: `${Math.max((day.count / maxDM) * 100, 4)}%` }}
                  />
                </div>
                {/* Seven labels share a phone's width, so they must not wrap. */}
                <span className="w-full truncate text-center font-mono text-[10px] text-muted">
                  {day.date}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Top Keywords */}
        <div className="lg:col-span-1 panel rounded p-4 sm:p-6">
          <h2 className="rotulo mb-4">Palavras-chave que mais disparam</h2>
          <div className="space-y-3">
            {stats?.topKeywords.length === 0 && (
              <p className="text-sm text-muted py-8">
                Nenhuma palavra-chave disparou ainda
              </p>
            )}
            {stats?.topKeywords.map((keyword) => (
              <div key={keyword.keyword} className="flex items-center justify-between gap-3">
                <span className="truncate text-sm font-medium text-foreground">
                  {keyword.keyword}
                </span>
                <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
                  {keyword.count}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="lg:col-span-2 panel rounded p-4 sm:p-6">
          <h2 className="rotulo mb-4">Atividade recente</h2>
          <div className="space-y-3 max-h-60 overflow-y-auto">
            {stats?.recentLogs.length === 0 && (
              <p className="text-sm text-muted text-center py-8">
                Nada aconteceu ainda
              </p>
            )}
            {stats?.recentLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground truncate">
                    @{log.commenterName ?? "desconhecido"}
                  </p>
                  <p className="text-xs text-muted truncate">
                    {log.instagramAccount
                      ? `@${log.instagramAccount.username} · `
                      : ""}
                    {log.commentText}
                  </p>
                </div>
                <StatusBadge status={log.status} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Atalhos */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {quickActions.map((action) => (
          <Link
            key={action.href}
            href={action.href}
            className="panel group p-4 transition-colors hover:border-accent/40"
          >
            <p className="flex items-center justify-between text-sm font-medium text-foreground">
              {action.label}
              <span className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent">→</span>
            </p>
            <p className="mt-1 text-xs text-muted">{action.hint}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
