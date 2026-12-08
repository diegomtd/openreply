"use client";

import { useState, type FormEvent } from "react";
import type { WelcomeFlow } from "@/lib/instagram/welcome";

const field = "min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm";
const initial: WelcomeFlow = {
  enabled: false,
  message: "",
  choices: [{ label: "", response: "", tag: "" }],
};

export function InstagramWelcomeSettings({ accountId, username }: { accountId: string; username: string }) {
  const [flow, setFlow] = useState<WelcomeFlow | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [campaignRef, setCampaignRef] = useState("");
  const link = campaignRef
    ? "https://ig.me/m/" + encodeURIComponent(username) + "?ref=" + encodeURIComponent(campaignRef)
    : "";

  async function load() {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/instagram/welcome?conta=" + encodeURIComponent(accountId));
      if (!response.ok) throw new Error();
      const result = await response.json() as { flow: WelcomeFlow | null };
      setFlow(result.flow ?? initial);
    } catch {
      setStatus("Não foi possível carregar as boas-vindas.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!flow) return;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/instagram/welcome", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, flow }),
      });
      const result = await response.json();
      if (!response.ok) {
        setStatus(result.error ?? "Não foi possível salvar.");
        return;
      }
      setFlow(result.flow);
      setStatus("Boas-vindas salvas.");
    } catch {
      setStatus("Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  function changeChoice(index: number, property: "label" | "response" | "tag", value: string) {
    setFlow((previous) => previous && ({
      ...previous,
      choices: previous.choices.map((choice, position) =>
        position === index ? { ...choice, [property]: value } : choice
      ),
    }));
  }

  return (
    <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer text-sm font-medium">@{username}</summary>
      <div className="mt-3 space-y-4">
        {flow ? (
          <form onSubmit={save} className="space-y-3">
            <fieldset disabled={busy} className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={flow.enabled} onChange={(event) => setFlow({ ...flow, enabled: event.target.checked })} />
                Enviar boas-vindas no primeiro Direct de texto
              </label>
              <label className="grid gap-1 text-sm">
                Mensagem de boas-vindas
                <textarea className={field} required maxLength={1000} rows={3} value={flow.message}
                  onChange={(event) => setFlow({ ...flow, message: event.target.value })} />
              </label>
              {flow.choices.map((choice, index) => (
                <fieldset className="grid gap-2 rounded-lg border border-border p-3" key={index}>
                  <legend className="px-1 text-sm">Opção {index + 1}</legend>
                  <label className="grid gap-1 text-sm">
                    Texto no botão
                    <input className={field} value={choice.label} required maxLength={20}
                      onChange={(event) => changeChoice(index, "label", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Resposta após a escolha
                    <textarea className={field} value={choice.response} required rows={2} maxLength={1000}
                      onChange={(event) => changeChoice(index, "response", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Etiqueta opcional
                    <input className={field} value={choice.tag ?? ""} maxLength={40}
                      onChange={(event) => changeChoice(index, "tag", event.target.value)} />
                  </label>
                  {flow.choices.length > 1 && (
                    <button type="button" className="justify-self-start text-sm text-muted"
                      onClick={() => setFlow({ ...flow, choices: flow.choices.filter((_, position) => position !== index) })}>
                      Remover opção
                    </button>
                  )}
                </fieldset>
              ))}
              <div className="flex flex-wrap gap-3">
                {flow.choices.length < 3 && (
                  <button type="button" className={field}
                    onClick={() => setFlow({ ...flow, choices: [...flow.choices, { label: "", response: "" }] })}>
                    Adicionar opção
                  </button>
                )}
                <button className="btn-primary">Salvar boas-vindas</button>
              </div>
            </fieldset>
          </form>
        ) : (
          <button type="button" className={field} disabled={busy} onClick={() => void load()}>
            {busy ? "Carregando…" : "Editar boas-vindas"}
          </button>
        )}
        {status && <p role="status" className="text-sm text-muted">{status}</p>}
        <div className="border-t border-border pt-3">
          <label className="grid gap-1 text-sm">
            Referência do link para o Direct
            <input className={field} value={campaignRef} maxLength={80} placeholder="bio-dezembro"
              onChange={(event) => setCampaignRef(event.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))} />
          </label>
          {link && <input className={field + " mt-2 w-full"} value={link} readOnly aria-label="Link com referência" onFocus={(event) => event.currentTarget.select()} />}
        </div>
      </div>
    </details>
  );
}
