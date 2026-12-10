import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { allowsAdvancedInstagram } from "@/lib/billing/plans";
import { easyAutomationDraft, isEssentialDraft, textMessage } from "./campaign-draft";
export { easyAutomationDraft } from "./campaign-draft";
import { canConnectEasyInstagram } from "./connections";
import { easyRequest, EasyInstagramError } from "./client";

const id = z.string().trim().min(1).max(160);
const remoteId = z.string().regex(/^[a-zA-Z0-9_-]{1,150}$/);
const instant = z.iso.datetime({ offset: true });
const publicMedia = z.url().max(1500).refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
}, "Use uma URL HTTPS pública para a mídia.");

export const easyPublication = z.strictObject({
  kind: z.enum(["IMAGE", "REELS", "CAROUSEL", "STORIES"]),
  text: z.string().trim().max(2200).optional(),
  media: z.array(z.strictObject({ url: publicMedia, type: z.enum(["image", "video"]) })).min(1).max(10),
  publishAt: instant.optional(),
}).refine(({ kind, media }) => {
  if (kind === "CAROUSEL") return media.length >= 2;
  if (media.length !== 1) return false;
  return kind === "STORIES" || media[0].type === (kind === "REELS" ? "video" : "image");
}, "Confira o número e o tipo de mídias.");

export const easyOperation = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("draft"), accountId: id, draft: easyAutomationDraft }),
  z.strictObject({ action: z.literal("status"), accountId: id, automationId: remoteId, enabled: z.boolean() }),
  z.strictObject({ action: z.literal("test"), accountId: id, automationId: remoteId, message: textMessage }),
  z.strictObject({ action: z.literal("publish"), accountId: id, post: easyPublication }),
]);

export function toEasyAutomation({ name, message, flow }: z.infer<typeof easyAutomationDraft>) {
  const scopedWords = flow.trigger !== "first" ? { match: "keyword", keywords: flow.keywords, keyword_mode: "exact" } : {};
  const trigger = flow.trigger === "comment"
    ? { type: "comment_received", ...scopedWords, ...(flow.postId ? { post_id: flow.postId } : {}) }
    : flow.trigger === "first"
      ? { type: "dm_received", match: "first_message" }
      : { type: "dm_received", ...scopedWords };
  const steps: object[] = [];
  if (flow.trigger === "comment" && flow.publicReply) steps.push({ type: "reply_comment", text: flow.publicReply });

  if (flow.trigger === "first" && flow.choices) {
    const field = "anzol_menu_choice";
    steps.push(
      { type: "ask", text: message, buttons: flow.choices.map((choice) => choice.label), save_to: field, expect: "choice" },
      {
        type: "condition",
        paths: flow.choices.map((choice) => ({
          name: choice.label, match: "all",
          rules: [{ source: "field", key: field, op: "equals", value: choice.label }],
          steps: [{ type: "reply_text", text: choice.reply }],
        })),
        otherwise: [{ type: "stop" }],
      },
    );
  } else {
    steps.push({ type: "reply_text", text: message });
  }
  if (flow.trigger !== "comment" && flow.followUp) {
    steps.push({ type: "wait", minutes: flow.followUp.minutes }, { type: "reply_text", text: flow.followUp.text });
  }
  return { name, trigger, steps, enabled: false };
}

export async function easyWorkspaceStatus(workspaceId: string) {
  const [connections, available, workspace] = await Promise.all([
    prisma.easyInstagramChannel.findMany({
      where: { account: { workspaceId } },
      select: {
        lastEventAt: true,
        account: { select: { id: true, username: true, webhookSubscribed: true } },
      },
      orderBy: { account: { connectedAt: "desc" } },
    }),
    canConnectEasyInstagram(workspaceId),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { commercialPlan: true } }),
  ]);
  return {
    available,
    plan: workspace?.commercialPlan ?? null,
    connections: connections.map(({ account, lastEventAt }) => ({ ...account, lastEventAt })),
  };
}

async function channelFor(workspaceId: string, id: string) {
  return prisma.easyInstagramChannel.findFirst({
    where: { account: { id, workspaceId } },
    select: { id: true, account: { select: { workspace: { select: { commercialPlan: true } } } } },
  });
}

const automationRow = z.object({
  id: remoteId, channel_id: remoteId, name: z.string(), enabled: z.boolean(), status: z.string().optional(),
});
const automationDetails = automationRow.extend({
  trigger: z.object({ type: z.string(), match: z.string().optional() }).optional(),
  steps: z.array(z.object({ type: z.string() })).optional(),
});

function isEssentialAutomation(automation: z.infer<typeof automationDetails>) {
  return automation.trigger?.match === "keyword"
    && ["comment_received", "dm_received"].includes(automation.trigger.type)
    && Boolean(automation.steps?.length)
    && automation.steps?.every(({ type }) => type === "reply_text" || type === "reply_comment");
}

const advancedPlanRequired = "Os retornos automáticos e as boas-vindas no primeiro Direct estão no plano Vendas.";

const postRow = z.object({
  id: remoteId, status: z.string(), text: z.string().nullable().optional(),
  publish_at: z.string().nullable().optional(),
  failure_kind: z.string().nullable().optional(),
});
const list = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item) });
type Result = { status: number; body: unknown };
const result = (body: unknown, status = 200): Result => ({ body, status });

function providerFailure(error: unknown): Result {
  const status = error instanceof EasyInstagramError ? error.status : 502;
  if (status === 402) return result({ error: "A EasyCoexistence informou cobrança pendente." }, 402);
  if (status === 429) return result({ error: "A EasyCoexistence atingiu o limite de requisições. Tente novamente." }, 429);
  if (status === 404) return result({ error: "O canal ou a campanha saiu da EasyCoexistence." }, 404);
  if (status === 400 || status === 422) return result({ error: "A EasyCoexistence rejeitou os parâmetros da operação." }, 422);
  return result({ error: "A EasyCoexistence não respondeu com sucesso." }, 502);
}

export async function inspectEasyWorkspaceAccount(workspaceId: string, accountId: string): Promise<Result> {
  const channel = await channelFor(workspaceId, accountId);
  if (!channel) return result({ error: "Perfil EasyCoexistence indisponível." }, 404);
  try {
    const [automations, posts] = await Promise.all([
      easyRequest("/channels/" + channel.id + "/automations"),
      easyRequest("/channels/" + channel.id + "/posts"),
    ]);
    return result({
      automations: list(automationRow).parse(automations).data,
      posts: list(postRow).parse(posts).data,
    });
  } catch (error) {
    return providerFailure(error);
  }
}

export async function operateEasyWorkspaceAccount(
  workspaceId: string, command: z.infer<typeof easyOperation>
): Promise<Result> {
  const channel = await channelFor(workspaceId, command.accountId);
  if (!channel) return result({ error: "Perfil EasyCoexistence indisponível." }, 404);
  if (!(await canConnectEasyInstagram(workspaceId))) {
    return result({ error: "As operações da EasyCoexistence estão desabilitadas neste workspace." }, 403);
  }
  const base = "/channels/" + channel.id;
  const advanced = allowsAdvancedInstagram(channel.account.workspace.commercialPlan);
  try {
    switch (command.action) {
      case "draft":
        if (!advanced && !isEssentialDraft(command.draft)) return result({ error: advancedPlanRequired }, 403);
        return result(automationRow.parse(await easyRequest(base + "/automations", "POST", toEasyAutomation(command.draft))), 201);
      case "status":
      case "test": {
        const path = "/automations/" + command.automationId;
        const raw = await easyRequest(path);
        const before = automationRow.parse(raw);
        if (before.channel_id !== channel.id) return result({ error: "Campanha indisponível." }, 404);
        if (command.action === "status") {
          if (command.enabled && !advanced) {
            const details = automationDetails.safeParse(raw);
            if (!details.success || !isEssentialAutomation(details.data)) {
              return result({ error: "O Essencial ativa campanhas de palavra-chave com respostas de texto. Confira o fluxo ou selecione o plano Vendas." }, 403);
            }
          }
          return result(automationRow.parse(await easyRequest(path, "PATCH", { enabled: command.enabled })));
        }
        return result(await easyRequest(path + "/test", "POST", { text: command.message }));
      }
      case "publish": {
        const { kind, text, media, publishAt } = command.post;
        if (publishAt) {
          const delay = Date.parse(publishAt) - Date.now();
          if (delay < 60_000 || delay > 90 * 24 * 60 * 60 * 1000) {
            return result({ error: "Agende entre um minuto e 90 dias." }, 422);
          }
        }
        return result(postRow.parse(await easyRequest(base + "/posts", "POST", {
          ig_type: kind, text, media, ...(publishAt ? { publish_at: publishAt } : {}),
        })), 201);
      }
    }
  } catch (error) {
    return providerFailure(error);
  }
}
