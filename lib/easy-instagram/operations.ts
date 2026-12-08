import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { canConnectEasyInstagram } from "./connections";
import { easyRequest, EasyInstagramError } from "./client";

const id = z.string().trim().min(1).max(160);
const remoteId = z.string().regex(/^[a-zA-Z0-9_-]{1,150}$/);
const instant = z.iso.datetime({ offset: true });
const textMessage = z.string().trim().min(1).max(1000)
  .refine((text) => new TextEncoder().encode(text).length <= 1000, "Use até 1.000 bytes de texto.");
const keywords = z.array(z.string().trim().min(1).max(50)).min(1).max(10);
const menu = z.array(z.strictObject({
  label: z.string().trim().min(1).max(20),
  reply: textMessage,
})).min(1).max(3).refine((items) =>
  new Set(items.map(({ label }) => label.toLowerCase())).size === items.length, "Use nomes distintos.");

const comment = z.strictObject({
  trigger: z.literal("comment"),
  keywords,
  postId: z.string().regex(/^\d{1,40}$/).optional(),
  publicReply: textMessage.optional(),
});
const direct = z.strictObject({
  trigger: z.literal("direct"),
  keywords,
  followUp: z.strictObject({ minutes: z.number().int().min(1).max(1435), text: textMessage }).optional(),
});
const first = z.strictObject({
  trigger: z.literal("first"),
  choices: menu.optional(),
  followUp: z.strictObject({ minutes: z.number().int().min(1).max(1435), text: textMessage }).optional(),
});

export const easyAutomationDraft = z.strictObject({
  name: z.string().trim().min(1).max(100),
  message: textMessage,
  flow: z.discriminatedUnion("trigger", [comment, direct, first]),
});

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
  const [connections, available] = await Promise.all([
    prisma.easyInstagramChannel.findMany({
      where: { account: { workspaceId } },
      select: {
        lastEventAt: true,
        account: { select: { id: true, username: true, webhookSubscribed: true } },
      },
      orderBy: { account: { connectedAt: "desc" } },
    }),
    canConnectEasyInstagram(workspaceId),
  ]);
  return { available, connections: connections.map(({ account, lastEventAt }) => ({ ...account, lastEventAt })) };
}

async function channelFor(workspaceId: string, id: string) {
  return prisma.easyInstagramChannel.findFirst({
    where: { account: { id, workspaceId } },
    select: { id: true },
  });
}

const automationRow = z.object({
  id: remoteId, channel_id: remoteId, name: z.string(), enabled: z.boolean(), status: z.string().optional(),
});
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
  try {
    switch (command.action) {
      case "draft":
        return result(automationRow.parse(await easyRequest(base + "/automations", "POST", toEasyAutomation(command.draft))), 201);
      case "status":
      case "test": {
        const path = "/automations/" + command.automationId;
        const before = automationRow.parse(await easyRequest(path));
        if (before.channel_id !== channel.id) return result({ error: "Campanha indisponível." }, 404);
        if (command.action === "status") {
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
