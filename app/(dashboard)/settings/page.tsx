"use client";

import { Suspense, useEffect, useState } from "react";
import type { AccountOption } from "@/components/account-select";
import { InstagramConnectNotice } from "@/components/instagram-connect-notice";
import { EasyInstagramSettings } from "@/components/easy-instagram-settings";
import { InstagramWelcomeSettings } from "@/components/instagram-welcome-settings";
import { WORKSPACE_ROLE_LABELS, WORKSPACE_TEAM_ROLES, canGrantWorkspaceRole, type WorkspaceTeamRole } from "@/lib/workspace-permissions";
import AparenciaForm from "@/components/aparencia-form";
import { Avatar } from "@/components/top-bar";

interface SettingsData {
  workspace: {
    name: string;
    dmsSentThisPeriod: number;
  };
  instagramAccount: {
    id: string;
    username: string;
    instagramId: string;
    tokenExpiresAt: string | null;
    webhookSubscribed: boolean;
  } | null;
  instagramAccounts: Array<
    AccountOption & {
      tokenExpiresAt: string | null;
      webhookSubscribed: boolean;
    }
  >;
}

interface WorkspaceMembersData {
  currentUserRole: "OWNER" | WorkspaceTeamRole;
  currentUserId: string;
  workspaceOwnerId: string;
  members: Array<{
    id: string;
    role: "OWNER" | WorkspaceTeamRole;
    createdAt: string;
    user: {
      id: string;
      email: string | null;
      name: string | null;
    };
  }>;
  invitations: Array<{
    id: string;
    email: string;
    role: "OWNER" | WorkspaceTeamRole;
    inviteUrl: string;
    expiresAt: string;
  }>;
}

interface AutomationRules {
  contactCooldownHours: number;
  optOutKeywords: string[];
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [rules, setRules] = useState<AutomationRules | null>(null);
  const [cooldownDraft, setCooldownDraft] = useState("12");
  const [optOutDraft, setOptOutDraft] = useState("");
  const [rulesSaved, setRulesSaved] = useState(false);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [membersData, setMembersData] = useState<WorkspaceMembersData | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceTeamRole>("MEMBER");
  const [memberError, setMemberError] = useState<string | null>(null);
  const [directEmail, setDirectEmail] = useState("");
  const [directName, setDirectName] = useState("");
  const [directRole, setDirectRole] = useState<WorkspaceTeamRole>("MEMBER");
  const [directError, setDirectError] = useState<string | null>(null);
  const [directResult, setDirectResult] = useState<{
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch("/api/dashboard/stats").then((res) => res.json()),
      fetch("/api/workspace/members").then((res) => res.json()),
      fetch("/api/workspace/settings").then((res) => res.json()),
    ])
      .then(([statsPayload, membersPayload, rulesPayload]) => {
        if (statsPayload.success) setData(statsPayload.data);
        if (membersPayload.success) setMembersData(membersPayload.data);
        if (rulesPayload.success) {
          setRules(rulesPayload.data);
          setCooldownDraft(String(rulesPayload.data.contactCooldownHours));
          setOptOutDraft(rulesPayload.data.optOutKeywords.join(", "));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function changeMember(memberId: string, role?: WorkspaceTeamRole) {
    setBusy("member:" + memberId);
    setMemberError(null);
    try {
      const response = await fetch("/api/workspace/members", {
        method: role ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, ...(role ? { role } : {}) }),
      });
      const payload = await response.json();
      if (payload.success) setMembersData(payload.data);
      else setMemberError(payload.error ?? "Não foi possível alterar a equipe.");
    } catch {
      setMemberError("Não foi possível alterar a equipe.");
    } finally {
      setBusy(null);
    }
  }

  async function refreshMembers() {
    const res = await fetch("/api/workspace/members");
    const payload = await res.json();
    if (payload.success) setMembersData(payload.data);
  }

  async function saveAutomationRules(event: React.FormEvent) {
    event.preventDefault();
    setRulesError(null);
    setRulesSaved(false);
    setBusy("rules");

    const hours = Math.max(0, Math.min(8760, Number(cooldownDraft) || 0));
    const res = await fetch("/api/workspace/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactCooldownHours: hours,
        optOutKeywords: optOutDraft
          .split(",")
          .map((word) => word.trim())
          .filter(Boolean),
      }),
    });
    const payload = await res.json();
    setBusy(null);

    if (!payload.success) {
      setRulesError(payload.error ?? "Não foi possível salvar");
      return;
    }
    setRules(payload.data);
    setCooldownDraft(String(payload.data.contactCooldownHours));
    setOptOutDraft(payload.data.optOutKeywords.join(", "));
    setRulesSaved(true);
  }

  async function disconnectInstagram(instagramAccountId: string) {
    // Desconectar apaga: as automações da conta saem junto, e com elas os
    // registros de DM, os contatos e os cliques. O texto antigo dizia que as
    // automações "param de enviar", o que fazia isto parecer reversível.
    setBusy(`disconnect:${instagramAccountId}`);
    const impactResponse = await fetch(
      `/api/instagram/disconnect?instagramAccountId=${encodeURIComponent(
        instagramAccountId
      )}`
    );
    const impactPayload = await impactResponse.json().catch(() => null);
    setBusy(null);

    const impact = impactPayload?.success ? impactPayload.data : null;
    const willDelete = impact
      ? [
          `${impact.automations} ${impact.automations === 1 ? "automação" : "automações"}`,
          `${impact.contacts} ${impact.contacts === 1 ? "contato" : "contatos"}`,
          `${impact.dmLogs} ${impact.dmLogs === 1 ? "registro de DM" : "registros de DM"}`,
        ].join(", ")
      : null;

    if (
      !confirm(
        [
          impact
            ? `Desconectar @${impact.username} APAGA os dados dela.`
            : "Desconectar APAGA os dados desta conta.",
          willDelete ? `Vão junto: ${willDelete}.` : null,
          "Isso não tem volta. Para só parar de enviar, desative as automações.",
        ]
          .filter(Boolean)
          .join("\n\n")
      )
    ) {
      return;
    }

    setBusy(`disconnect:${instagramAccountId}`);
    await fetch("/api/instagram/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instagramAccountId }),
    });
    window.location.reload();
  }

  async function inviteMember(event: React.FormEvent) {
    event.preventDefault();
    setMemberError(null);
    setBusy("invite");
    const res = await fetch("/api/workspace/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    });
    const payload = await res.json();
    if (payload.success) {
      setMembersData(payload.data);
      setInviteEmail("");
    } else {
      setMemberError(payload.error ?? "Não foi possível convidar");
    }
    setBusy(null);
  }

  async function removeInvitation(invitationId: string) {
    setBusy(`invite:${invitationId}`);
    await fetch("/api/workspace/members", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invitationId }),
    });
    await refreshMembers();
    setBusy(null);
  }

  async function createDirectAccess(event: React.FormEvent) {
    event.preventDefault();
    setDirectError(null);
    setDirectResult(null);
    setBusy("direct-access");
    const res = await fetch("/api/workspace/members/direct-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: directEmail,
        name: directName || undefined,
        role: directRole,
      }),
    });
    const payload = await res.json();
    setBusy(null);
    if (!payload.success) {
      setDirectError(payload.error ?? "Não foi possível criar o acesso");
      return;
    }
    // A senha só existe nesta resposta — não fica guardada em lugar nenhum
    // que dê pra ver de novo depois. Fica na tela até a pessoa trocar de
    // aba ou recarregar, de propósito, para dar tempo de copiar.
    setDirectResult(payload.data);
    setDirectEmail("");
    setDirectName("");
    await refreshMembers();
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);
    setBusy("password");
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const payload = await res.json();
    setBusy(null);
    if (!payload.success) {
      setPasswordError(payload.error ?? "Não foi possível trocar a senha");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setPasswordSaved(true);
    window.location.replace("/login?mode=senha&saved=1");
  }

  if (loading) {
    return <div className="panel h-64 p-8 animate-pulse" />;
  }

  const accounts = data?.instagramAccounts ?? [];
  const canManageMembers =
    membersData?.currentUserRole === "OWNER" ||
    membersData?.currentUserRole === "ADMIN";
  const grantableRoles = WORKSPACE_TEAM_ROLES.filter((role) => canGrantWorkspaceRole(membersData?.currentUserRole ?? "VIEWER", role));

  return (
    <div className="max-w-2xl mx-auto space-y-8">
      {/* Surfaces the ?instagram= code the OAuth routes redirect back with.
          Needs a Suspense boundary: useSearchParams in a prerendered client
          page fails the production build without one. */}
      <Suspense fallback={null}>
        <InstagramConnectNotice />
      </Suspense>

      <section id="contas" className="panel scroll-mt-24 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="rotulo">Instagram</p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">
              Contas conectadas
            </h2>
            <p className="mt-1 text-xs text-muted">
              Os webhooks de comentário e as respostas privadas dependem
              desta conexão.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ${
              accounts.length > 0
                ? "bg-success/10 text-success"
                : "bg-warning/10 text-warning"
            }`}
          >
            <span className="luz" style={{ width: 6, height: 6 }} />
            {accounts.length > 0
              ? `${accounts.length} ${accounts.length === 1 ? "conectada" : "conectadas"}`
              : "Sem conexão"}
          </span>
        </div>

        <div className="mt-6 grid gap-3">
          {accounts.length === 0 && (
            <p className="rounded-xl border border-dashed border-border-hover p-6 text-center text-sm text-muted">
              Conecte uma conta profissional do Instagram para criar
              automações.
            </p>
          )}
          {accounts.map((account) => (
            <div
              key={account.id}
              className="flex flex-col gap-4 rounded-xl border border-border bg-background/40 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar username={account.username} ok size="md" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    @{account.username}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-full border border-border px-2 py-0.5 font-mono text-muted">
                      token até{" "}
                      {account.tokenExpiresAt
                        ? new Date(account.tokenExpiresAt).toLocaleDateString("pt-BR")
                        : "—"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 font-mono ${
                        account.webhookSubscribed ? "text-success" : "text-warning"
                      }`}
                    >
                      <span className="luz" style={{ width: 5, height: 5 }} />
                      {account.webhookSubscribed ? "webhook ativo" : "webhook pendente"}
                    </span>
                  </div>
                </div>
              </div>
              {canManageMembers && <button
                onClick={() => disconnectInstagram(account.id)}
                disabled={busy === `disconnect:${account.id}`}
                className="inline-flex items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted transition-colors hover:border-error/40 hover:bg-error/10 hover:text-error disabled:opacity-50"
              >
                {busy === `disconnect:${account.id}`
                  ? "Desconectando…"
                  : "Desconectar"}
              </button>}
            </div>
          ))}

          {canManageMembers && <a
            href="/api/instagram/connect"
            className="group flex items-center gap-3 rounded-xl border border-dashed border-border-hover p-4 text-sm transition-colors hover:border-accent/50 hover:bg-accent-soft"
          >
            <span className="grid h-10 w-10 place-items-center rounded-full bg-accent text-lg font-light text-on-accent">
              +
            </span>
            <span>
              <span className="block font-medium text-foreground">
                {accounts.length > 0 ? "Conectar outra conta" : "Conectar Instagram"}
              </span>
              <span className="block text-xs text-muted">
                Login oficial do Instagram, conta profissional
              </span>
            </span>
          </a>}
        </div>
      </section>

      {canManageMembers && accounts.length > 0 && (
        <section className="panel space-y-3 p-4 sm:p-6">
          <h2 className="text-base font-semibold">Boas-vindas e links do Direct</h2>
          {accounts.map((account) => (
            <InstagramWelcomeSettings key={account.id} accountId={account.id} username={account.username} />
          ))}
        </section>
      )}
      <EasyInstagramSettings canConnect={canManageMembers} />
      <AparenciaForm podeEditar={canManageMembers} />

      <section className="panel p-4 sm:p-6">
        <h2 className="text-base font-semibold mb-6">Time</h2>
        <div className="space-y-3">
          {membersData && membersData.members.map((member) => (
            <div
              key={member.id}
              className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {member.user.name ?? member.user.email ?? "Membro sem nome"}
                </p>
                <p className="text-xs text-muted">{member.user.email}</p>
              </div>
              {canManageMembers && member.role !== "OWNER" &&
              member.user.id !== membersData.currentUserId && member.user.id !== membersData.workspaceOwnerId &&
              canGrantWorkspaceRole(membersData.currentUserRole, member.role) ? (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {grantableRoles.length > 1 && (
                    <select aria-label="Papel do membro" value={member.role}
                      disabled={busy === "member:" + member.id}
                      onChange={(event) => void changeMember(member.id, event.target.value as WorkspaceTeamRole)}
                      className="rounded border border-border bg-surface px-2 py-1.5 text-xs">
                      {grantableRoles.map((role) => <option value={role} key={role}>{WORKSPACE_ROLE_LABELS[role]}</option>)}
                    </select>
                  )}
                  <button type="button" disabled={busy === "member:" + member.id}
                    onClick={() => void changeMember(member.id)}
                    className="rounded border border-error/20 px-2 py-1.5 text-xs text-error">
                    Remover
                  </button>
                </div>
              ) : (
                <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted">
                  {WORKSPACE_ROLE_LABELS[member.role]}
                </span>
              )}
            </div>
          ))}
        </div>

        {membersData?.invitations.length ? (
          <div className="mt-6 border-t border-border pt-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
              Convites pendentes
            </p>
            <div className="space-y-3">
              {membersData.invitations.map((invitation) => (
                <div
                  key={invitation.id}
                  className="flex flex-col gap-3 rounded border border-border bg-surface/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {invitation.email}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {WORKSPACE_ROLE_LABELS[invitation.role]} · {invitation.inviteUrl}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void navigator.clipboard?.writeText(invitation.inviteUrl)
                      }
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:border-border-hover hover:text-foreground"
                    >
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => removeInvitation(invitation.id)}
                      disabled={busy === `invite:${invitation.id}`}
                      className="rounded-lg border border-error/20 px-3 py-1.5 text-xs font-medium text-error transition-colors hover:bg-error/10 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {canManageMembers && (
          <form
            onSubmit={inviteMember}
            className="mt-6 grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_140px_auto]"
          >
            <input
              type="email"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="pessoa@email.com"
              className="rounded border border-border bg-surface px-4 py-2 text-sm text-foreground outline-none transition-colors focus:border-accent/40"
              required
            />
            <select
              value={inviteRole}
              onChange={(event) =>
                setInviteRole(event.target.value as WorkspaceTeamRole)
              }
              className="rounded border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-accent/40"
            >
              {grantableRoles.map((role) => <option value={role} key={role}>{WORKSPACE_ROLE_LABELS[role]}</option>)}
            </select>
            <button
              type="submit"
              disabled={busy === "invite"}
              className="rounded bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {busy === "invite" ? "Convidando…" : "Convidar"}
            </button>
            {memberError && (
              <p className="sm:col-span-3 text-sm text-error">{memberError}</p>
            )}
          </form>
        )}

        {canManageMembers && (
          <div className="mt-6 border-t border-border pt-4">
            <p className="text-sm font-medium text-foreground">Acesso direto</p>
            <p className="mt-1 text-xs text-muted">
              Cria uma conta nova com senha temporária. A senha aparece uma vez para você compartilhar com a pessoa.
              Use o formulário acima para adicionar quem já tem conta.
            </p>

            <form
              onSubmit={createDirectAccess}
              className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_140px_auto]"
            >
              <input
                type="email"
                value={directEmail}
                onChange={(event) => setDirectEmail(event.target.value)}
                placeholder="pessoa@email.com"
                className="rounded border border-border bg-surface px-4 py-2 text-sm text-foreground outline-none transition-colors focus:border-accent/40"
                required
              />
              <input
                type="text"
                value={directName}
                onChange={(event) => setDirectName(event.target.value)}
                placeholder="Nome (opcional)"
                className="rounded border border-border bg-surface px-4 py-2 text-sm text-foreground outline-none transition-colors focus:border-accent/40"
              />
              <select
                value={directRole}
                onChange={(event) =>
                  setDirectRole(event.target.value as WorkspaceTeamRole)
                }
                className="rounded border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-accent/40"
              >
                {grantableRoles.map((role) => <option value={role} key={role}>{WORKSPACE_ROLE_LABELS[role]}</option>)}
              </select>
              <button
                type="submit"
                disabled={busy === "direct-access"}
                className="rounded border border-border px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-border-hover disabled:opacity-50"
              >
                {busy === "direct-access" ? "Criando…" : "Criar acesso"}
              </button>
              {directError && (
                <p className="sm:col-span-4 text-sm text-error">{directError}</p>
              )}
            </form>

            {directResult && (
              <div className="mt-4 rounded border border-accent/30 bg-accent/10 p-4">
                <p className="text-sm font-semibold text-foreground">
                  Acesso criado para {directResult.email}
                </p>
                <p className="mt-2 text-xs text-muted">
                  Senha temporária — copie agora, ela não aparece de novo.
                  Peça para a pessoa trocar assim que entrar, em Configurações
                  → Sua senha.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="rounded bg-surface px-3 py-1.5 text-sm text-foreground">
                    {directResult.temporaryPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.clipboard?.writeText(
                        directResult.temporaryPassword
                      )
                    }
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:border-border-hover hover:text-foreground"
                  >
                    Copiar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel p-4 sm:p-6">
        <h2 className="text-base font-semibold mb-2">Sua senha</h2>
        <p className="mb-6 text-xs text-muted">
          Opcional — sem senha cadastrada, o login continua pelo link por
          e-mail normalmente.
        </p>

        <form onSubmit={changePassword} className="max-w-sm space-y-4">
          <div>
            <label
              htmlFor="currentPassword"
              className="text-sm font-medium text-foreground"
            >
              Senha atual
            </label>
            <input
              id="currentPassword"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Deixe em branco se ainda não tem senha"
              autoComplete="current-password"
              className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="newPassword"
              className="text-sm font-medium text-foreground"
            >
              Nova senha
            </label>
            <input
              id="newPassword"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="Pelo menos 8 caracteres"
              autoComplete="new-password"
              required
              className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy === "password"}
            className="rounded bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {busy === "password" ? "Salvando…" : "Salvar senha"}
          </button>
          {passwordError && <p className="text-sm text-error">{passwordError}</p>}
          {passwordSaved && (
            <p className="text-sm text-success">Senha salva.</p>
          )}
        </form>
      </section>

      <section className="panel p-4 sm:p-6">
        <h2 className="text-base font-semibold mb-2">Regras de automação</h2>
        <p className="mb-6 text-xs text-muted">
          Valem por cima da frequência configurada em cada automação.
        </p>

        <form onSubmit={saveAutomationRules} className="space-y-5">
          <div>
            <label
              htmlFor="contactCooldownHours"
              className="text-sm font-medium text-foreground"
            >
              Nunca mandar duas vezes para a mesma pessoa em menos de
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                id="contactCooldownHours"
                type="number"
                min={0}
                max={8760}
                value={cooldownDraft}
                onChange={(e) => setCooldownDraft(e.target.value)}
                className="w-24 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground focus:border-accent/40 focus:outline-none"
              />
              <span className="text-xs text-muted">horas</span>
            </div>
            <p className="mt-1.5 text-xs text-muted">
              Um teto que vale para todas as automações somadas, então várias
              campanhas que dão match não enviam cada uma a sua. 0 desliga e
              deixa a frequência por conta de cada automação. Não vale quando a
              pessoa toca num botão — ali ela está pedindo.
            </p>
          </div>

          <div>
            <label
              htmlFor="optOutKeywords"
              className="text-sm font-medium text-foreground"
            >
              Palavras extras de descadastro
            </label>
            <input
              id="optOutKeywords"
              value={optOutDraft}
              onChange={(e) => setOptOutDraft(e.target.value)}
              placeholder="me tira, não quero mais"
              className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-muted">
              Separadas por vírgula. Um DM que seja só uma dessas palavras
              silencia a pessoa em todas as automações. Já vêm de fábrica: parar,
              pare, para, sair, stop, cancelar, cancela, descadastrar,
              desinscrever, remover, unsubscribe, chega.
            </p>
          </div>

          {rulesError && <p className="text-xs text-error">{rulesError}</p>}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={busy === "rules" || !rules}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-40"
            >
              {busy === "rules" ? "Salvando…" : "Salvar regras"}
            </button>
            {rulesSaved && <span className="text-xs text-success">Salvo</span>}
          </div>
        </form>
      </section>

      <section className="panel p-4 sm:p-6">
        <h2 className="text-base font-semibold mb-6">Uso</h2>
        <div className="flex items-center justify-between gap-3 py-3">
          <div>
            <p className="text-sm font-medium text-foreground">
              DMs enviados neste mês
            </p>
            <p className="text-xs text-muted mt-0.5">
              No seu próprio servidor — sem limite de plano.
            </p>
          </div>
          <span className="text-sm font-semibold text-foreground">
            {data?.workspace.dmsSentThisPeriod ?? 0}
          </span>
        </div>
      </section>
    </div>
  );
}
