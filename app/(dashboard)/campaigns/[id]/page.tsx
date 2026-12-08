"use client";

/**
 * Campaign Detail
 *
 * Clicking a campaign opens this read-only view: a summary of the automation
 * à esquerda, e as abas Números / Prévia à direita. Editar e pausar/ativar
 * live in the top bar.
 */

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import CampaignPreview, { type PreviewTab } from "@/components/campaign-preview";

interface Campaign {
  id: string;
  name: string;
  postId: string | null;
  postUrl: string | null;
  pendingNextReel: boolean;
  matchAnyPost: boolean;
  keywords: string[];
  matchAnyWord: boolean;
  dmTriggerEnabled: boolean;
  liveCommentTriggerEnabled: boolean;
  storyReplyTriggerEnabled: boolean;
  storyMentionTriggerEnabled: boolean;
  dmMessage: string;
  openingDmEnabled: boolean;
  openingDmMessage: string | null;
  openingDmVariantB?: string | null;
  openingDmButtonLabel: string | null;
  linkButtonLabel: string | null;
  requireFollow: boolean;
  followPromptMessage: string | null;
  followPromptButtonLabel: string | null;
  followUpEnabled: boolean;
  followUpMessage: string | null;
  followUpDelayMinutes: number | null;
  steps?: { order: number; message: string; delayMinutes: number }[];
  publicReplyEnabled: boolean;
  publicReplyMessage: string | null;
  publicReplyMessages: string[];
  isActive: boolean;
  instagramAccountId: string;
  instagramAccount: { username: string };
  trackedLinks?: {
    destinationUrl: string;
    label?: string | null;
    trackedUrl?: string;
  }[];
  analytics: {
    sent: number;
    read: number;
    readRate: number;
    skipped: number;
    failed: number;
    clicks: number;
    ctr: number;
  };
}

type Tab = "insights" | "preview";

export default function CampaignDetailPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [postThumb, setPostThumb] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("insights");
  const [previewTab, setPreviewTab] = useState<PreviewTab>("dm");
  const [busy, setBusy] = useState(false);
  const [experiment, setExperiment] = useState<Array<{
    variant: string; sent: number; read: number; taps: number; tapRate: number | null; bonuses: number; followUps: number;
  }> | null>(null);

  useEffect(() => {
    fetch("/api/automations", { cache: "no-store" })
      .then((r) => r.json())
      .then((payload) => {
        if (!payload.success) return setNotFound(true);
        const found = (payload.data as Campaign[]).find((c) => c.id === id);
        if (!found) return setNotFound(true);
        setCampaign(found);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!campaign) return;
    const acct = campaign.instagramAccountId;
    fetch(`/api/instagram/profile?instagramAccountId=${acct}`)
      .then((r) => r.json())
      .then((d) =>
        setAvatarUrl(d.success ? d.data.profilePictureUrl ?? null : null)
      )
      .catch(() => setAvatarUrl(null));

    if (campaign.postId) {
      fetch(`/api/instagram/posts?instagramAccountId=${acct}&limit=50`)
        .then((r) => r.json())
        .then((payload) => {
          if (!payload.success) return;
          const hit = (
            payload.data as {
              id: string;
              thumbnail_url?: string;
              media_url?: string;
            }[]
          ).find((p) => p.id === campaign.postId);
          setPostThumb(hit?.thumbnail_url ?? hit?.media_url ?? null);
        })
        .catch(() => setPostThumb(null));
    }
  }, [campaign]);

  useEffect(() => {
    if (!campaign?.openingDmVariantB) return;
    const controller = new AbortController();
    fetch("/api/automations?experimento=" + encodeURIComponent(id), { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => setExperiment(payload?.data ?? null))
      .catch(() => {});
    return () => controller.abort();
  }, [campaign?.openingDmVariantB, id]);

  async function toggleActive() {
    if (!campaign) return;
    setBusy(true);
    try {
      await fetch(`/api/automations?id=${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !campaign.isActive }),
      });
      setCampaign({ ...campaign, isActive: !campaign.isActive });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="panel h-64 rounded" />;
  }
  if (notFound || !campaign) {
    return (
      <div className="panel rounded p-8 text-center">
        <p className="text-sm text-muted">Automação não encontrada.</p>
        <button
          onClick={() => router.push("/campaigns")}
          className="mt-4 rounded border border-border px-4 py-2 text-sm text-muted hover:text-foreground"
        >
          Voltar para automações
        </button>
      </div>
    );
  }

  const publicReplies =
    campaign.publicReplyMessages && campaign.publicReplyMessages.length > 0
      ? campaign.publicReplyMessages
      : campaign.publicReplyMessage
        ? [campaign.publicReplyMessage]
        : [];
  const hasLink = Boolean(campaign.trackedLinks?.[0]?.destinationUrl);
  const hasSecondLink = Boolean(campaign.trackedLinks?.[1]?.destinationUrl);

  const trigger = campaign.matchAnyPost
    ? "Qualquer post ou reel"
    : campaign.pendingNextReel
      ? "Seu próximo reel"
      : "Um post ou reel específico";
  const matchText = campaign.matchAnyWord
    ? "Qualquer comentário"
    : campaign.keywords.join(", ") || "Sem palavras-chave";

  // A sequência vem de `steps`. O par followUp* é o formato antigo, mantido como
  // fallback para uma automação que a migration não tenha convertido.
  const sequence =
    campaign.steps && campaign.steps.length > 0
      ? campaign.steps.map((step) => ({
          message: step.message,
          delayMinutes: step.delayMinutes,
        }))
      : campaign.followUpEnabled && campaign.followUpMessage
        ? [
            {
              message: campaign.followUpMessage,
              delayMinutes: campaign.followUpDelayMinutes ?? 0,
            },
          ]
        : [];

  const metrics = [
    { label: "Envios", value: campaign.analytics.sent },
    { label: "Lidos", value: campaign.analytics.read ?? 0 },
    { label: "Cliques", value: campaign.analytics.clicks },
    { label: "Falhas", value: campaign.analytics.failed },
  ];

  // Funil enviado → lido → clicado. É o que diz ONDE a automação perde: se
  // ninguém lê, o problema é o gatilho ou a janela de 24h; se leem e não
  // clicam, é a mensagem.
  const funnel = [
    {
      label: "Enviado",
      value: campaign.analytics.sent,
      rate: campaign.analytics.sent > 0 ? 100 : 0,
    },
    {
      label: "Lido",
      value: campaign.analytics.read ?? 0,
      rate: campaign.analytics.readRate ?? 0,
    },
    {
      label: "Clicou",
      value: campaign.analytics.clicks,
      rate: campaign.analytics.ctr,
    },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_1fr]">
      {/* Left: config summary */}
      <div className="space-y-6">
        <div className="flex items-center gap-2">
          <Link
            href="/campaigns"
            className="text-sm text-muted hover:text-foreground"
          >
            &larr; Campaigns
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <h1 className="truncate text-lg font-semibold">{campaign.name}</h1>
          <span
            className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
              campaign.isActive
                ? "bg-success/10 text-success"
                : "bg-muted/10 text-muted"
            }`}
          >
            {campaign.isActive ? "ATIVA" : "Pausada"}
          </span>
        </div>

        <Summary title="Quando alguém comentar em">
          <div className="flex items-center gap-3">
            {postThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={postThumb}
                alt="Post"
                className="h-14 w-14 rounded object-cover"
              />
            ) : (
              <div className="grid h-14 w-14 place-items-center rounded bg-surface-hover text-[10px] text-muted">
                {campaign.matchAnyPost || campaign.pendingNextReel ? "Qualquer" : "Post"}
              </div>
            )}
            <span className="text-sm text-foreground">{trigger}</span>
          </div>
        </Summary>

        <Summary title="E o comentário tiver">
          <FieldBox>{matchText}</FieldBox>
          {campaign.liveCommentTriggerEnabled && (
                <p className="text-sm text-muted">Live · comentários respondidos no Direct</p>
              )}

          {campaign.dmTriggerEnabled && (
            <p className="text-xs text-muted">
              Responde também quando mandarem{" "}
              {campaign.matchAnyWord ? "qualquer DM" : "essas palavras no DM"}.
            </p>
          )}
          {campaign.storyReplyTriggerEnabled && (
            <p className="text-xs text-muted">
              Responde quem responder um story{" "}
              {campaign.matchAnyWord ? "com qualquer coisa" : "com essas palavras"}.
            </p>
          )}
          {campaign.storyMentionTriggerEnabled && (
            <p className="text-xs text-muted">
              Responde quem mencionar a conta no story (menção não tem texto,
              então toda menção conta).
            </p>
          )}
          {publicReplies.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted">Resposta pública no post</p>
              {publicReplies.map((m, i) => (
                <FieldBox key={i}>{m}</FieldBox>
              ))}
            </div>
          )}
        </Summary>

        {campaign.openingDmEnabled && (
          <Summary title="A pessoa recebe um DM de abertura">
            <FieldBox>{campaign.openingDmMessage || "Mensagem de abertura"}</FieldBox>
            <FieldBox>{campaign.openingDmButtonLabel || "Botão"}</FieldBox>
          </Summary>
        )}

        {campaign.requireFollow && (
          <Summary title="Ela precisa te seguir antes">
            <FieldBox>
              {campaign.followPromptMessage ||
                "antes de eu te mandar o link, um favor: me segue aqui. é de graça, não ganho nada com isso. toca no botão quando estiver me seguindo e eu te envio na hora"}
            </FieldBox>
            <FieldBox>
              {campaign.followPromptButtonLabel || "estou te seguindo"}
            </FieldBox>
          </Summary>
        )}

        <Summary title="Depois disso, ela recebe um DM">
          <FieldBox>{campaign.dmMessage}</FieldBox>
          {hasLink && (
            <FieldBox>{campaign.linkButtonLabel || "Abrir link"}</FieldBox>
          )}
          {hasSecondLink && (
            <FieldBox>
              {campaign.trackedLinks?.[1]?.label || "Abrir link"}
            </FieldBox>
          )}
        </Summary>

        {hasLink && (
          <Summary title="O link exato que é enviado">
            {campaign.trackedLinks
              ?.filter((link) => link.destinationUrl)
              .map((link, i) => (
                <div key={i} className="space-y-1">
                  <div className="rounded border border-border bg-surface px-3 py-2">
                    <p className="select-all break-all font-mono text-xs text-foreground">
                      {link.trackedUrl ?? link.destinationUrl}
                    </p>
                  </div>
                  <p className="text-xs text-muted">
                    {link.label ? `${link.label} · ` : ""}redireciona para{" "}
                    <span className="break-all">{link.destinationUrl}</span>
                  </p>
                </div>
              ))}
          </Summary>
        )}

        {sequence.length > 0 && (
          <Summary title="E depois, nesta ordem">
            {sequence.map((step, index) => (
              <div key={index} className="space-y-1">
                <FieldBox>{step.message}</FieldBox>
                <p className="text-xs text-muted">
                  {step.delayMinutes > 0
                    ? `${step.delayMinutes} min depois ${
                        index === 0 ? "do link" : "da anterior"
                      }.`
                    : `Logo depois ${index === 0 ? "do link" : "da anterior"}.`}
                </p>
              </div>
            ))}
          </Summary>
        )}
      </div>

      {/* Right: top bar + tabs */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 border-b border-border pb-3">
          <div className="flex gap-4">
            <TabButton active={tab === "insights"} onClick={() => setTab("insights")}>
              Números
            </TabButton>
            <TabButton active={tab === "preview"} onClick={() => setTab("preview")}>
              Prévia
            </TabButton>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/campaigns/${campaign.id}/edit`}
              className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
            >
              Editar
            </Link>
            <button
              onClick={toggleActive}
              disabled={busy}
              className={`rounded border px-3 py-1.5 text-sm disabled:opacity-50 ${
                campaign.isActive
                  ? "border-error/30 text-error hover:bg-error/10"
                  : "border-success/30 text-success hover:bg-success/10"
              }`}
            >
              {campaign.isActive ? "Pausar" : "Ativar"}
            </button>
          </div>
        </div>
      {tab === "insights" && experiment && (
        <section className="panel rounded-xl p-4">
          <h2 className="font-semibold">Teste A/B do funil</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[24rem] text-left text-sm">
              <thead><tr><th>Variação</th><th>Enviadas</th><th>Lidas</th><th>Toques no botão</th><th>Taxa de toque</th><th>Bônus</th><th>Retornos</th></tr></thead>
              <tbody>{experiment.map((variant) => (
                <tr key={variant.variant} className="border-t border-border">
                  <td className="py-2">{variant.variant}</td><td>{variant.sent}</td><td>{variant.read}</td>
                  <td>{variant.taps}</td><td>{variant.tapRate === null ? "—" : variant.tapRate.toFixed(1) + "%"}</td>
                  <td>{variant.bonuses}</td><td>{variant.followUps}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}


        {tab === "insights" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {metrics.map((m) => (
                <div key={m.label} className="panel rounded p-4">
                  <p className="text-sm text-muted">{m.label}</p>
                  <p className="mt-1 text-2xl font-semibold text-foreground">
                    {m.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="panel rounded p-4 sm:p-6">
              <h2 className="text-sm font-semibold text-foreground">Funil</h2>
              <p className="mt-1 text-xs text-muted">
                Onde a automação perde gente. Se ninguém lê, o problema é o
                gatilho ou a janela de 24h do Instagram. Se leem e não clicam, é
                a mensagem.
              </p>
              <div className="mt-5 space-y-3">
                {funnel.map((step) => (
                  <div key={step.label} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-foreground">{step.label}</span>
                      <span className="text-muted">
                        {step.value}
                        {step.label !== "Enviado" && (
                          <span className="ml-2 text-xs">{step.rate}%</span>
                        )}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-hover">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.min(100, Math.max(step.value > 0 ? 2 : 0, step.rate))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {campaign.analytics.sent > 0 &&
                (campaign.analytics.read ?? 0) === 0 && (
                  <p className="mt-4 text-xs text-muted">
                    Nenhuma leitura registrada ainda. O Instagram só manda recibo
                    de leitura em algumas conversas, então esta linha pode ficar
                    em zero mesmo com gente lendo.
                  </p>
                )}
            </div>
          </div>
        )}

        {tab === "preview" && (
          <div className="flex justify-center sm:justify-start">
          <CampaignPreview
            tab={previewTab}
            onTabChange={setPreviewTab}
            username={campaign.instagramAccount.username}
            avatarUrl={avatarUrl}
            postThumb={postThumb}
            caption=""
            sampleComment={campaign.matchAnyWord ? "nice!" : campaign.keywords[0] ?? "LINK"}
            dmTriggerEnabled={campaign.dmTriggerEnabled}
            publicReplyEnabled={campaign.publicReplyEnabled}
            publicReplyMessage={publicReplies[0] ?? ""}
            openingDmEnabled={campaign.openingDmEnabled}
            openingDmMessage={campaign.openingDmMessage ?? ""}
            openingDmButtonLabel={campaign.openingDmButtonLabel ?? ""}
            revealMessage={campaign.dmMessage}
            hasLink={hasLink}
            linkButtonLabel={campaign.linkButtonLabel ?? "Abrir link"}
            linkUrl={
              campaign.trackedLinks?.[0]?.trackedUrl ??
              campaign.trackedLinks?.[0]?.destinationUrl
            }
            hasSecondLink={hasSecondLink}
            secondLinkButtonLabel={
              campaign.trackedLinks?.[1]?.label ?? "Abrir link"
            }
            requireFollow={campaign.requireFollow}
            followPromptMessage={campaign.followPromptMessage ?? ""}
            followPromptButtonLabel={
              campaign.followPromptButtonLabel ?? "i'm following"
            }
            followUpEnabled={sequence.length > 0}
            followUpSteps={sequence}
          />
          </div>
        )}
      </div>
    </div>
  );
}

function Summary({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </div>
  );
}

function FieldBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded border border-border bg-surface px-3 py-2 text-sm text-foreground">
      {children}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`border-b-2 pb-2 text-sm font-medium ${
        active
          ? "border-accent text-foreground"
          : "border-transparent text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
