"use client";

import { useState } from "react";
import { isEssentialDraft, parseGuidedDraft, type EasyCampaignDraft } from "@/lib/easy-instagram/campaign-draft";
import { instagramCampaignPrompt } from "@/lib/easy-instagram/guide-prompt";

type Props = {
  advanced: boolean;
  canSave: boolean;
  busy: boolean;
  username?: string;
  onSave: (draft: EasyCampaignDraft) => Promise<boolean>;
};

const targets = {
  comment: "Palavra no comentário",
  direct: "Palavra no Direct",
  first: "Primeiro Direct",
};

export function GuidedEasyCampaign({ advanced, canSave, busy, username, onSave }: Props) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<EasyCampaignDraft | null>(null);
  const [notice, setNotice] = useState("");
  const [showPrompt, setShowPrompt] = useState(false);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(instagramCampaignPrompt);
      setNotice("Prompt copiado. Cole em uma nova conversa no ChatGPT.");
    } catch {
      setShowPrompt(true);
      setNotice("Selecione e copie o texto do prompt.");
    }
  }

  function review() {
    const parsed = parseGuidedDraft(text);
    setDraft(parsed);
    setNotice(parsed ? "" : "Confira o JSON da campanha. Cole apenas o bloco com nome, mensagem e gatilho que o prompt gerou.");
  }

  const included = draft && (advanced || isEssentialDraft(draft));

  return (
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">Criar com o ChatGPT</summary>
      <div className="mt-3 grid gap-3 text-sm">
        <p className="text-muted">Copie o prompt, responda às perguntas no ChatGPT e traga o JSON da campanha para revisar.</p>
        <button type="button" className="btn-primary justify-self-start" onClick={() => void copyPrompt()}>Copiar prompt</button>
        {showPrompt && <textarea readOnly aria-label="Prompt para ChatGPT" value={instagramCampaignPrompt}
          className="rounded-lg border border-border bg-surface p-2" rows={8} onFocus={(event) => event.currentTarget.select()} />}
        <label className="grid gap-1">
          JSON da campanha
          <textarea className="rounded-lg border border-border bg-surface p-2 font-mono" rows={4} maxLength={8000}
            value={text} onChange={(event) => { setText(event.target.value); setDraft(null); setNotice(""); }} />
        </label>
        <button type="button" className="justify-self-start rounded-lg border border-border px-3 py-2" onClick={review}>Revisar campanha</button>
        {notice && <p role="status" className="text-muted">{notice}</p>}
        {draft && (
          <div className="space-y-2 break-words rounded-lg border border-border p-3">
            <p className="font-semibold">{draft.name}</p>
            <p>{targets[draft.flow.trigger]}{username && " · @" + username}</p>
            {draft.flow.trigger !== "first" && <p>Palavras-chave · {draft.flow.keywords.join(", ")}</p>}
            {draft.flow.trigger === "comment" && (
              <p>{draft.flow.postId ? "Publicação " + draft.flow.postId : "Qualquer publicação com a palavra-chave"}</p>
            )}
            <p className="whitespace-pre-wrap">{draft.message}</p>
            {draft.flow.trigger === "comment" && draft.flow.publicReply && <p>Resposta pública · {draft.flow.publicReply}</p>}
            {draft.flow.trigger === "first" && draft.flow.choices && (
              <ul className="space-y-1">
                {draft.flow.choices.map(({ label, reply }) => <li key={label}><strong>{label}</strong> · {reply}</li>)}
              </ul>
            )}
            {draft.flow.trigger !== "comment" && draft.flow.followUp && (
              <p>Retorno após {draft.flow.followUp.minutes} min · {draft.flow.followUp.text}</p>
            )}
            {!included && <p>Este fluxo usa recursos do plano Vendas.</p>}
            {!canSave && <p>Conecte e selecione um perfil com encaminhamento ativo para salvar.</p>}
            <button type="button" className="btn-primary" disabled={!included || !canSave || busy}
              onClick={async () => {
                if (await onSave(draft)) {
                  setDraft(null);
                  setText("");
                  setNotice("Rascunho salvo. A lista mostra o estado da campanha.");
                }
              }}>
              Salvar rascunho guiado
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
