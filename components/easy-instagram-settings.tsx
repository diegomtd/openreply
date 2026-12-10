"use client";

import { useEffect, useState, type FormEvent } from "react";
import { GuidedEasyCampaign } from "@/components/guided-easy-campaign";
import { allowsAdvancedInstagram, pilotPlanLabel, type InstagramPlan } from "@/lib/billing/plans";

type Profile = { id: string; username: string; webhookSubscribed: boolean; lastEventAt: string | null };
type ProviderStatus = { available: boolean; canEdit: boolean; plan: InstagramPlan | null; connections: Profile[] };
type ManagedData = {
  automations: { id: string; name: string; enabled: boolean }[];
  posts: { id: string; text?: string | null; status: string; failure_kind?: string | null }[];
};

const input = "min-w-0 rounded-lg border border-border bg-surface p-2 text-sm";
const control = "rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
const callbackLabels: Record<string, string> = {
  connected: "Perfil do Instagram conectado pela EasyCoexistence.",
  cancelled: "Conexão cancelada.",
  account_conflict: "O perfil já faz parte de outra conexão do Anzol.",
  provider_pending: "A EasyCoexistence ainda está preparando esse perfil.",
  webhook_pending: "A conexão foi registrada. O encaminhamento de eventos precisa de revisão.",
  invalid_session: "A sessão de conexão expirou. Inicie a conexão novamente.",
  error: "A conexão falhou. Tente novamente pelo painel.",
};

async function managed<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Não foi possível concluir a operação.");
  return data as T;
}

export function EasyInstagramSettings({ canConnect }: { canConnect: boolean }) {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [activity, setActivity] = useState<ManagedData | null>(null);
  const [account, setAccount] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState("comment");
  const [mediaKind, setMediaKind] = useState("IMAGE");

  useEffect(() => {
    const abort = new AbortController();
    const result = new URLSearchParams(window.location.search).get("easy-instagram");
    void fetch("/api/instagram/easy", { signal: abort.signal })
      .then(managed<ProviderStatus>)
      .then((data) => {
        if (result) setNotice(callbackLabels[result] ?? "");
        setStatus(data);
        setAccount(data.connections[0]?.id ?? "");
      })
      .catch(() => {});
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!account) return;
    const abort = new AbortController();
    void fetch("/api/instagram/easy?conta=" + encodeURIComponent(account), { signal: abort.signal })
      .then(managed<ManagedData>)
      .then(setActivity)
      .catch((error: Error) => { if (error.name !== "AbortError") setNotice(error.message); });
    return () => abort.abort();
  }, [account]);

  async function connect() {
    setBusy(true);
    setNotice("");
    try {
      const result = await managed<{ url: string }>(await fetch("/api/instagram/easy/connect", { method: "POST" }));
      window.location.assign(result.url);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Conexão indisponível.");
      setBusy(false);
    }
  }

  async function change(command: object, label: string) {
    setBusy(true);
    setNotice("");
    let saved = false;
    try {
      await managed(await fetch("/api/instagram/easy", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountId: account, ...command }),
      }));
      saved = true;
      setNotice(label);
      setActivity(await managed<ManagedData>(await fetch("/api/instagram/easy?conta=" + encodeURIComponent(account))));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "A operação falhou.");
    } finally {
      setBusy(false);
    }
    return saved;
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => (form.get(key)?.toString() ?? "").trim();
    const words = value("keywords").split(",").map((word) => word.trim()).filter(Boolean);
    const choices = [1, 2, 3].map((i) => ({ label: value("option" + i), reply: value("reply" + i) }))
      .filter(({ label, reply }) => Boolean(label || reply));
    const next = value("followUp");
    const followUp = next ? { minutes: Number(value("delay")), text: next } : undefined;
    const flow = kind === "comment"
      ? { trigger: "comment", keywords: words, postId: value("postId") || undefined, publicReply: value("publicReply") || undefined }
      : kind === "first"
        ? { trigger: "first", choices: choices.length ? choices : undefined, followUp }
        : { trigger: "direct", keywords: words, followUp };
    await change({ action: "draft", draft: { name: value("name"), message: value("message"), flow } }, "Rascunho criado.");
  }

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const files = String(form.get("media") || "").split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
    const date = String(form.get("time") || "");
    const video = mediaKind === "REELS" || (mediaKind === "STORIES" && form.get("storyVideo") === "on");
    await change({
      action: "publish", post: {
        kind: mediaKind, media: files.map((url) => ({ url, type: video ? "video" : "image" })),
        text: String(form.get("text") || ""),
        publishAt: date ? new Date(date).toISOString() : undefined,
      },
    }, date ? "Publicação agendada." : "Publicação enviada para a fila da EasyCoexistence.");
  }

  if (!status || (!status.available && !status.connections.length && !notice)) return null;
  const profile = status.connections.find(({ id }) => id === account);
  const edit = Boolean(status.available && status.canEdit && profile?.webhookSubscribed);
  const advanced = allowsAdvancedInstagram(status.plan);
  return (
    <section className="panel space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Instagram via EasyCoexistence</h2>
        {status.available && canConnect && (
          <button className="btn-primary" disabled={busy} type="button" onClick={() => void connect()}>
            Conectar perfil
          </button>
        )}
      </div>
      {status.plan && <p className="text-sm text-muted">Plano {pilotPlanLabel(status.plan)}</p>}
      {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
      {status.connections.length > 0 && (
        <label className="grid gap-1 text-sm">Perfil
          <select className={input} value={account} onChange={(event) => {
            setActivity(null);
            setAccount(event.target.value);
          }}>
            {status.connections.map(({ id, username }) => <option value={id} key={id}>@{username}</option>)}
          </select>
        </label>
      )}
      {profile && (
        <p className="text-sm text-muted">
          {profile.webhookSubscribed ? "Evento encaminhado ao Direct do Anzol" : "Encaminhamento pendente"}
          {profile.lastEventAt && " · último evento " + new Date(profile.lastEventAt).toLocaleString("pt-BR")}
        </p>
      )}
      {activity && (
        <ul className="divide-y divide-border text-sm">
          {activity.automations.map((automation) => (
            <li key={automation.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{automation.name} · {automation.enabled ? "Ativa" : "Pausada"}</span>
              {edit && <button type="button" className={control} disabled={busy}
                onClick={() => void change({ action: "status", automationId: automation.id, enabled: !automation.enabled }, "Estado atualizado.")}>
                {automation.enabled ? "Pausar" : "Ativar"}
              </button>}
            </li>
          ))}
        </ul>
      )}
      {status.available && status.canEdit && (
        <GuidedEasyCampaign key={account} advanced={advanced} canSave={edit} busy={busy} username={profile?.username}
          onSave={(draft) => change({ action: "draft", draft }, "Rascunho criado.")} />
      )}
      {edit && (
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Nova automação de Direct</summary>
          <form className="mt-3 grid gap-3" onSubmit={saveDraft}>
            <label className="grid gap-1 text-sm">Nome<input className={input} name="name" required maxLength={100} /></label>
            <label className="grid gap-1 text-sm">Gatilho
              <select className={input} value={kind} onChange={(event) => setKind(event.target.value)}>
                {advanced && <option value="first">Primeiro Direct</option>}
                <option value="direct">Palavra no Direct</option>
                <option value="comment">Palavra no comentário</option>
              </select>
            </label>
            {kind !== "first" && <label className="grid gap-1 text-sm">Palavras separadas por vírgula<input className={input} name="keywords" required /></label>}
            {kind === "comment" && (
              <>
                <label className="grid gap-1 text-sm">ID da publicação<input className={input} name="postId" pattern="[0-9]+" placeholder="Opcional" /></label>
                <label className="grid gap-1 text-sm">Resposta pública opcional<input className={input} name="publicReply" maxLength={1000} /></label>
              </>
            )}
            <label className="grid gap-1 text-sm">Mensagem<textarea className={input} name="message" required maxLength={1000} /></label>
            {kind === "first" && (
              <fieldset className="grid gap-2">
                <legend className="pb-2 text-sm">Escolhas opcionais</legend>
                {[1, 2, 3].map((i) => (
                  <div className="grid gap-2 sm:grid-cols-2" key={i}>
                    <input className={input} aria-label={"Opção " + i} placeholder={"Opção " + i} name={"option" + i} maxLength={20} />
                    <input className={input} aria-label={"Resposta " + i} placeholder="Resposta à opção" name={"reply" + i} maxLength={1000} />
                  </div>
                ))}
              </fieldset>
            )}
            {advanced && kind !== "comment" && (
              <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
                <label className="grid gap-1 text-sm">Retorno opcional<input className={input} name="followUp" maxLength={1000} /></label>
                <label className="grid gap-1 text-sm">Após quantos minutos<input className={input} name="delay" type="number" min={1} max={1435} defaultValue={30} /></label>
              </div>
            )}
            <button className="btn-primary justify-self-start" disabled={busy}>Salvar rascunho</button>
          </form>
        </details>
      )}
      {activity && activity.posts.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {activity.posts.map((post) => <li key={post.id} className="py-2">{post.text || post.id} · {post.status}{post.failure_kind && " · " + post.failure_kind}</li>)}
        </ul>
      )}
      {edit && (
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Publicar no Instagram</summary>
          <form className="mt-3 grid gap-3" onSubmit={schedule}>
            <label className="grid gap-1 text-sm">Formato<select className={input} value={mediaKind} onChange={(event) => setMediaKind(event.target.value)}>
              <option value="IMAGE">Imagem</option><option value="REELS">Reel</option>
              <option value="CAROUSEL">Carrossel</option><option value="STORIES">Story</option>
            </select></label>
            <label className="grid gap-1 text-sm">URLs públicas das mídias<textarea className={input} name="media" required placeholder="Uma URL HTTPS por linha" /></label>
            {mediaKind === "STORIES" && <label className="flex gap-2 text-sm"><input name="storyVideo" type="checkbox" />Story em vídeo</label>}
            <label className="grid gap-1 text-sm">Legenda<textarea className={input} name="text" maxLength={2200} /></label>
            <label className="grid gap-1 text-sm">Agendamento no horário do navegador<input className={input} name="time" type="datetime-local" /></label>
            <button className="btn-primary justify-self-start" disabled={busy}>Enviar para publicação</button>
          </form>
        </details>
      )}
    </section>
  );
}
