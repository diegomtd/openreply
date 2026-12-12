import { beforeEach, describe, expect, it, vi } from "vitest";

// A API de agentes deixa um agente de IA (o Netuno) ler e responder pelas
// contas conectadas. Estes testes travam as duas coisas que não podem quebrar:
// a chave e a regra de nunca mandar DM fria.

const { mockPrisma, meta } = vi.hoisted(() => ({
  mockPrisma: {
    instagramAccount: { findMany: vi.fn(), findFirst: vi.fn() },
    contact: { findUnique: vi.fn(), findMany: vi.fn() },
    dmLog: { findMany: vi.fn() },
    automation: { findMany: vi.fn() },
    followerSnapshot: { findMany: vi.fn() },
  },
  meta: {
    sendDirectMessage: vi.fn(),
    sendCommentReply: vi.fn(),
    sendPrivateReply: vi.fn(),
    setCommentHidden: vi.fn(),
    getAllUserMedia: vi.fn(),
    getRecentMediaComments: vi.fn(),
    getBusinessDiscovery: vi.fn(),
  },
}));

vi.mock("@/lib/db/client", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/meta/client", () => {
  class MetaApiError extends Error {
    constructor(public code: number, message = "meta") {
      super(message);
    }
  }
  return {
    MetaApiError,
    TokenExpiredError: class extends MetaApiError {},
    PermissionError: class extends MetaApiError {},
    getConversations: vi.fn(),
    getConversationMessages: vi.fn(),
    getFollowerCountSeries: vi.fn(),
    getMediaInsights: vi.fn(),
    getUserInfo: vi.fn(),
    isInstagramHandle: (h: string) => /^[A-Za-z0-9._]{1,30}$/.test(h.replace(/^@/, "")),
    ...meta,
  };
});

import { checkAgentAuth } from "@/lib/agent/auth";
import { getMediaInsights } from "@/lib/meta/client";
import { handleAgentRequest } from "@/lib/agent/router";

const TOKEN = "x".repeat(40);
const account = {
  id: "acc1",
  instagramId: "ig-owner",
  username: "i_mdiego",
  accessToken: "enc",
  tokenInvalidAt: null,
  tokenInvalidReason: null,
};

function req(method: string, path: string, body?: unknown, query = "") {
  return handleAgentRequest({
    workspaceId: "ws1", method,
    path: path.split("/").filter(Boolean),
    query: new URLSearchParams(query),
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.instagramAccount.findFirst.mockResolvedValue(account);
  mockPrisma.automation.findMany.mockResolvedValue([]);
  mockPrisma.dmLog.findMany.mockResolvedValue([]);
});

describe("checkAgentAuth", () => {
  it("blocks requests without a workspace", async () => {
    const response = await handleAgentRequest({ method: "GET", path: ["accounts"], query: new URLSearchParams(), body: null });
    expect(response.status).toBe(503);
  });
  it("fica desligada sem chave configurada, nunca aberta", () => {
    expect(checkAgentAuth(`Bearer ${TOKEN}`, undefined)).toMatchObject({ ok: false, status: 503 });
  });

  it("recusa chave curta configurada", () => {
    expect(checkAgentAuth("Bearer abc", "abc")).toMatchObject({ ok: false, status: 503 });
  });

  it("recusa header ausente ou chave errada", () => {
    expect(checkAgentAuth(null, TOKEN)).toMatchObject({ ok: false, status: 401 });
    expect(checkAgentAuth(`Bearer ${"y".repeat(40)}`, TOKEN)).toMatchObject({ ok: false, status: 401 });
  });

  it("aceita a chave certa", () => {
    expect(checkAgentAuth(`Bearer ${TOKEN}`, TOKEN)).toEqual({ ok: true });
  });
});

describe("POST accounts/:id/messages — sem DM fria", () => {
  it("recusa quem nunca escreveu", async () => {
    mockPrisma.contact.findUnique.mockResolvedValue(null);
    const res = await req("POST", "accounts/i_mdiego/messages", { recipientId: "u1", text: "oi" });
    expect(res.status).toBe(409);
    expect(meta.sendDirectMessage).not.toHaveBeenCalled();
  });

  it("recusa janela de 24h fechada", async () => {
    mockPrisma.contact.findUnique.mockResolvedValue({
      lastInboundMessageAt: new Date(Date.now() - 25 * 3_600_000),
      optedOut: false,
    });
    const res = await req("POST", "accounts/i_mdiego/messages", { recipientId: "u1", text: "oi" });
    expect(res.status).toBe(409);
    expect(meta.sendDirectMessage).not.toHaveBeenCalled();
  });

  it("recusa quem pediu para parar", async () => {
    mockPrisma.contact.findUnique.mockResolvedValue({
      lastInboundMessageAt: new Date(),
      optedOut: true,
    });
    const res = await req("POST", "accounts/i_mdiego/messages", { recipientId: "u1", text: "oi" });
    expect(res.status).toBe(409);
    expect(meta.sendDirectMessage).not.toHaveBeenCalled();
  });

  it("envia dentro da janela", async () => {
    mockPrisma.contact.findUnique.mockResolvedValue({
      lastInboundMessageAt: new Date(Date.now() - 3_600_000),
      optedOut: false,
    });
    meta.sendDirectMessage.mockResolvedValue({ recipient_id: "u1", message_id: "m1" });
    const res = await req("POST", "accounts/i_mdiego/messages", { recipientId: "u1", text: "oi" });
    expect(res.status).toBe(200);
    expect(meta.sendDirectMessage).toHaveBeenCalledWith("token", "ig-owner", "u1", "oi");
  });
});

describe("comentários", () => {
  it("responde em público", async () => {
    meta.sendCommentReply.mockResolvedValue({ id: "r1" });
    const res = await req("POST", "accounts/acc1/comments/c1/reply", { message: "valeu!" });
    expect(res).toEqual({ status: 200, body: { replied: true, id: "r1" } });
  });

  it("oculta por padrão e permite desocultar", async () => {
    meta.setCommentHidden.mockResolvedValue({ success: true });
    await req("POST", "accounts/acc1/comments/c1/hide", {});
    await req("POST", "accounts/acc1/comments/c1/hide", { hidden: false });
    expect(meta.setCommentHidden.mock.calls).toEqual([
      ["token", "c1", true],
      ["token", "c1", false],
    ]);
  });

  it("lista só os não respondidos e ignora comentários do dono", async () => {
    meta.getAllUserMedia.mockResolvedValue([
      { id: "m1", comments_count: 3, timestamp: "2026-10-17T00:00:00Z", media_type: "VIDEO" },
    ]);
    meta.getRecentMediaComments.mockResolvedValue([
      { id: "c1", text: "quanto custa?", from: { id: "u1" }, timestamp: "2026-10-17T10:00:00Z" },
      {
        id: "c2",
        text: "top",
        from: { id: "u2" },
        timestamp: "2026-10-17T09:00:00Z",
        replies: { data: [{ id: "r", from: { id: "ig-owner" } }] },
      },
      { id: "c3", text: "eu mesmo", from: { id: "ig-owner" }, timestamp: "2026-10-17T08:00:00Z" },
    ]);
    const res = await req("GET", "accounts/acc1/comments", undefined, "unanswered=1");
    const body = res.body as { comments: { id: string }[] };
    expect(body.comments.map((c) => c.id)).toEqual(["c1"]);
  });

  it("marca o comentário que é de uma automação ativa e o status dela", async () => {
    meta.getAllUserMedia.mockResolvedValue([
      { id: "m1", comments_count: 3, timestamp: "2026-10-17T00:00:00Z", media_type: "VIDEO" },
    ]);
    meta.getRecentMediaComments.mockResolvedValue([
      { id: "c1", text: "FIRMA!", from: { id: "u1" }, timestamp: "2026-10-17T10:00:00Z" },
      { id: "c2", text: "vou confirmar depois", from: { id: "u2" }, timestamp: "2026-10-17T09:00:00Z" },
      { id: "c3", text: "firma hq", from: { id: "u3" }, timestamp: "2026-10-17T08:00:00Z" },
    ]);
    mockPrisma.automation.findMany.mockResolvedValue([
      { id: "a1", name: "FIRMA", postId: null, matchAnyPost: true, keywords: ["firma", "firmahq"], matchAnyWord: false, wholeWordMatch: true },
    ]);
    mockPrisma.dmLog.findMany.mockResolvedValue([{ commentId: "c3", automationId: "a1", status: "FAILED" }]);
    const res = await req("GET", "accounts/acc1/comments");
    const body = res.body as { comments: { id: string; automation: { status: string; keyword: string | null } | null }[] };
    const porId = Object.fromEntries(body.comments.map((c) => [c.id, c.automation]));
    expect(porId.c1).toMatchObject({ keyword: "firma", status: "PENDING" });
    expect(porId.c2).toBeNull();
    expect(porId.c3).toMatchObject({ status: "FAILED" });
  });
});

describe("retenção (banco de conteúdo)", () => {
  it("traz tempo médio e pulo nos 3 s dos Reels e views do feed só com retention=1", async () => {
    meta.getAllUserMedia.mockResolvedValue([
      { id: "r1", media_type: "VIDEO", media_product_type: "REELS", media_url: "https://cdn/v.mp4", timestamp: "t" },
      { id: "f1", media_type: "CAROUSEL_ALBUM", media_product_type: "FEED", timestamp: "t" },
      { id: "f2", media_type: "VIDEO", media_product_type: "FEED", media_url: "https://cdn/feed.mp4", timestamp: "t" },
    ]);
    const insights = vi.mocked(getMediaInsights);
    insights.mockImplementation(async (_t, id, metrics) => {
      if (metrics.includes("reels_skip_rate")) throw new Error("em desenvolvimento");
      if (metrics[0] === "ig_reels_avg_watch_time") return { ig_reels_avg_watch_time: 7400 };
      if (metrics.length === 1 && metrics[0] === "views") return { views: id === "f1" ? 900 : 420 };
      return { reach: 10 };
    });
    const res = await req("GET", "accounts/acc1/media", undefined, "retention=1");
    const media = (res.body as { media: Record<string, unknown>[] }).media;
    expect(media[0]).toMatchObject({ avgWatchTimeMs: 7400, skipRate: null, mediaUrl: "https://cdn/v.mp4", reach: 10 });
    expect(media[1]).toMatchObject({ views: 900, mediaUrl: null });
    expect(media[2]).toMatchObject({ views: 420, mediaUrl: "https://cdn/feed.mp4" });

    const sem = await req("GET", "accounts/acc1/media");
    expect((sem.body as { media: Record<string, unknown>[] }).media[0]).not.toHaveProperty("avgWatchTimeMs");

    insights.mockClear();
    const semInsights = await req("GET", "accounts/acc1/media", undefined, "retention=1&insights=0");
    expect((semInsights.body as { media: Record<string, unknown>[] }).media[0]).not.toHaveProperty("avgWatchTimeMs");
    expect(insights).not.toHaveBeenCalled();
  });
});

describe("contas", () => {
  it("recusa conta com token inválido", async () => {
    mockPrisma.instagramAccount.findFirst.mockResolvedValue({
      ...account,
      tokenInvalidAt: new Date(),
      tokenInvalidReason: "senha trocada",
    });
    const res = await req("GET", "accounts/acc1/media");
    expect(res.status).toBe(409);
  });

  it("404 para conta desconhecida e rota desconhecida", async () => {
    mockPrisma.instagramAccount.findFirst.mockResolvedValue(null);
    expect((await req("GET", "accounts/nada/media")).status).toBe(404);
    expect((await req("GET", "qualquer")).status).toBe(404);
  });
});

describe("radar (business discovery)", () => {
  it("devolve números do perfil de referência com as réguas do juiz", async () => {
    meta.getBusinessDiscovery.mockResolvedValue({
      id: "x",
      username: "ref",
      followers_count: 1000,
      media_count: 2,
      via: "instagram",
      media: [
        { id: "m1", timestamp: "2026-11-01T00:00:00Z", like_count: 90, comments_count: 10, view_count: 50000, media_product_type: "REELS" },
      ],
    });
    const res = await req("GET", "accounts/acc1/discovery/@ref", undefined, "limit=10");
    expect(res.status).toBe(200);
    expect(meta.getBusinessDiscovery).toHaveBeenCalledWith("token", "ig-owner", "@ref", 10);
    const body = res.body as { followers: number; media: { engagementRate: number; viewsPerFollower: number; type: string }[] };
    expect(body.followers).toBe(1000);
    expect(body.media[0]).toMatchObject({ type: "REELS", engagementRate: 0.1, viewsPerFollower: 50 });
  });

  it("recusa @ inválido sem chamar a Meta", async () => {
    const res = await req("GET", "accounts/acc1/discovery/" + encodeURIComponent("a b{x}"));
    expect(res.status).toBe(400);
    expect(meta.getBusinessDiscovery).not.toHaveBeenCalled();
  });
});
