"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CRM_LABELS, CRM_OPEN_FOLLOW_UP, CRM_STAGES, isClosedStage, type CrmStage } from "@/lib/crm/policy";

type FollowUp = {
  id: string;
  dueAt: string;
  status: "SCHEDULED" | "SENDING" | "SENT" | "TASK" | "DONE" | "CANCELLED" | "REVIEW";
  automatic: boolean;
  reason: string | null;
  message: string | null;
};

export type LeadCardData = {
  id: string;
  label: string;
  account: string;
  inboxUrl: string;
  stage: CrmStage | null;
  paused: boolean;
  optedOut: boolean;
  connected: boolean;
  assigneeId: string | null;
  origin: string | null;
  directOrigin: string | null;
  welcomeSelection: string | null;
  postUrl: string | null;
  windowClosesAt: string | null;
  followUp: FollowUp | null;
};

const statusLabels: Record<FollowUp["status"], string> = {
  SCHEDULED: "Agendado",
  SENDING: "Em processamento",
  SENT: "Mensagem enviada",
  TASK: "Tarefa pendente",
  DONE: "Encerrado",
  CANCELLED: "Cancelado",
  REVIEW: "Conferir no Direct",
};

const timeLabel = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});

const selectClass = "min-h-10 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground";
const actionClass = "min-h-10 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-surface-hover disabled:opacity-60";

export function LeadCard({ lead, members, editable }: {
  lead: LeadCardData;
  editable: boolean;
  members: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [mode, setMode] = useState<"task" | "automatic">("task");
  const follow = lead.followUp;
  const hasOpenFollowUp = follow && CRM_OPEN_FOLLOW_UP.some((status) => status === follow.status);
  const canScheduleAutomatically =
    Boolean(lead.windowClosesAt && lead.connected && !lead.paused && !lead.optedOut);

  async function save(action: Record<string, unknown>, text: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await fetch("/api/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...action, contactId: lead.id }),
      });
      if (!result.ok) {
        const body = await result.json().catch(() => ({}));
        setFeedback({ text: body.error ?? "Não foi possível atualizar o lead.", error: true });
        if (result.status === 409) router.refresh();
        return false;
      }
      setFeedback({ text, error: false });
      router.refresh();
      return true;
    } catch {
      setFeedback({ text: "Não foi possível conectar. Tente de novo.", error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const minutes = Number(fields.get("delay"));
    const automatic = fields.get("mode") === "automatic";
    const saved = await save({
      action: "schedule",
      dueAt: new Date(Date.now() + minutes * 60_000).toISOString(),
      automatic,
      message: String(fields.get("message") ?? ""),
    }, automatic ? "Mensagem agendada." : "Tarefa agendada.");
    if (saved) { form.reset(); setMode("task"); }
  }

  return (
    <article className="rounded-xl border border-border bg-background p-3">
      <header className="space-y-1">
        <h3 className="break-words font-semibold text-foreground">{lead.label}</h3>
        <p className="text-xs text-muted">@{lead.account}</p>
        {lead.origin && <p className="break-words text-xs text-muted">{lead.origin}</p>}
        {lead.directOrigin && <p className="break-words text-xs text-muted">{lead.directOrigin}</p>}
        {lead.welcomeSelection && <p className="break-words text-xs text-muted">Escolha no Direct · {lead.welcomeSelection}</p>}
      </header>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        <Link href={lead.inboxUrl} className="text-accent hover:underline">Abrir Direct</Link>
        {lead.postUrl && <a href={lead.postUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">Abrir publicação</a>}
      </div>
      <div className="mt-3 grid gap-2">
        <label className="space-y-1 text-xs text-muted">
          <span>Etapa</span>
          <select
            className={selectClass} value={lead.stage ?? "NEW"} disabled={busy || !editable}
            onChange={(event) => void save({ action: "stage", stage: event.target.value, previous: lead.stage }, "Etapa atualizada.")}
          >
            {CRM_STAGES.map((stage) => <option key={stage} value={stage}>{CRM_LABELS[stage]}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted">
          <span>Responsável</span>
          <select
            className={selectClass}
            value={members.some((member) => member.id === lead.assigneeId) ? lead.assigneeId ?? "" : ""}
            disabled={busy || !editable}
            onChange={(event) => void save({ action: "assign", assigneeId: event.target.value || null }, "Responsável atualizado.")}
          >
            <option value="">Sem responsável</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.label}</option>)}
          </select>
        </label>
      </div>
      {follow && (
        <div className="mt-3 space-y-1 rounded-lg bg-surface px-2.5 py-2 text-sm">
          <p className="font-medium">{statusLabels[follow.status]} · {timeLabel.format(new Date(follow.dueAt))}</p>
          {follow.reason && <p className="text-xs text-muted">{follow.reason}</p>}
          {follow.message && <p className="line-clamp-2 break-words text-xs text-muted">{follow.message}</p>}
          {editable && (follow.status === "SCHEDULED" || follow.status === "TASK" || follow.status === "REVIEW") && (
            <button className={actionClass} type="button" disabled={busy || !editable}
              onClick={() => void save({ action: "finish", followUpId: follow.id }, "Retorno encerrado.")}>
              {follow.status === "SCHEDULED" ? "Encerrar agendamento" : "Concluir acompanhamento"}
            </button>
          )}
        </div>
      )}
      {editable && <details className="mt-3">
        <summary className="cursor-pointer py-2 text-sm font-medium text-accent">Acompanhar lead</summary>
        <div className="mt-1 space-y-3">
          <p className="text-xs text-muted">{lead.windowClosesAt
            ? "Janela do Direct até " + timeLabel.format(new Date(lead.windowClosesAt))
            : "Aguardando uma mensagem do contato para abrir a janela."}</p>
          <button className={actionClass} type="button" disabled={busy || !editable}
            onClick={() => void save({ action: "pause", paused: !lead.paused }, lead.paused ? "Envios automáticos liberados para novos agendamentos." : "Retornos automáticos pausados.")}>
            {lead.paused ? "Retomar automação" : "Pausar automação"}
          </button>
          {!hasOpenFollowUp && !isClosedStage(lead.stage) && (
            <form onSubmit={(event) => void schedule(event)} className="grid gap-2">
              <label className="space-y-1 text-xs text-muted">
                <span>Tipo de retorno</span>
                <select
                  name="mode" className={selectClass} value={mode}
                  onChange={(event) => setMode(event.target.value === "automatic" ? "automatic" : "task")}
                >
                  <option value="task">Tarefa para a equipe</option>
                  <option value="automatic" disabled={!canScheduleAutomatically}>Mensagem automática</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-muted">
                <span>Lembrar em</span>
                <select name="delay" className={selectClass} defaultValue="60">
                  <option value="15">15 minutos</option>
                  <option value="60">1 hora</option>
                  <option value="180">3 horas</option>
                  <option value="1440" disabled={mode === "automatic"}>24 horas</option>
                </select>
              </label>
              {mode === "automatic" && (
                <label className="space-y-1 text-xs text-muted">
                  <span>Mensagem no Direct</span>
                  <textarea name="message" className={selectClass + " min-h-24 p-2"} maxLength={1000} required />
                </label>
              )}
              <button className={actionClass} type="submit" disabled={busy || !editable}>Agendar retorno</button>
            </form>
          )}
        </div>
      </details>}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={"mt-2 text-xs " + (feedback.error ? "text-error" : "text-success")}>{feedback.text}</p>}
    </article>
  );
}
