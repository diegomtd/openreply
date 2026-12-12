import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { encryptToken } from "../lib/meta/oauth";
import { setTimeout as delay } from "node:timers/promises";
import { openingTestKey } from "../lib/funnels/opening-experiment";
import { hashPassword } from "../lib/auth/password";
import { prisma } from "../lib/db/client";
import { crmSummary, loadCrmBoard, loadCrmBoardFilterCounts, updateCrm } from "../lib/crm/store";

const main = { workspace: "crm-ci-a", account: "crm-ig-a", contact: "crm-contact-a" };
const other = { workspace: "crm-ci-b", account: "crm-ig-b", contact: "crm-contact-b" };

async function verifyBoardFilters(assigneeId: string, now: Date) {
  const secondAccount = await prisma.instagramAccount.create({
    data: {
      workspaceId: main.workspace, instagramId: "crm-ig-a-extra",
      username: "crm-ig-a-extra", accessToken: "fake-token-never-sent",
    },
  });
  const past = new Date(now.getTime() - 60_000);
  const future = new Date(now.getTime() + 3_600_000);
  const contacts = [
    { id: "crm-review", account: main.account, stage: "PROPOSAL", assignee: assigneeId, status: "REVIEW", dueAt: past },
    { id: "crm-future", account: main.account, stage: "QUALIFIED", assignee: null, status: "SCHEDULED", dueAt: future },
    { id: "crm-done", account: main.account, stage: "WON", assignee: null, status: "DONE", dueAt: past },
    { id: "crm-extra-review", account: secondAccount.id, stage: "PROPOSAL", assignee: null, status: "REVIEW", dueAt: past },
  ] as const;

  for (const contact of contacts) {
    await prisma.contact.create({
      data: {
        id: contact.id, workspaceId: main.workspace, instagramAccountId: contact.account,
        igsid: contact.id, name: contact.id,
        crmStage: contact.stage, crmAssigneeId: contact.assignee,
        crmFollowUps: { create: { automatic: contact.status === "REVIEW", status: contact.status, dueAt: contact.dueAt } },
      },
    });
  }
  await prisma.crmFollowUp.create({
    data: { contactId: other.contact, automatic: false, status: "TASK", dueAt: past },
  });

  const scope = { workspaceId: main.workspace, instagramAccountId: main.account };
  const totals = (await loadCrmBoardFilterCounts(scope, now)).map(({ id, total }) => [id, total]);
  assert.deepEqual(totals, [["overdue", 1], ["review", 1], ["unassigned", 2]]);

  const expected = [
    ["overdue", [main.contact]],
    ["review", ["crm-review"]],
    ["unassigned", [main.contact, "crm-future"]],
  ] as const;
  for (const [filter, leads] of expected) {
    const board = await loadCrmBoard({ ...scope, filter, now, page: 1 });
    assert.deepEqual(board.flatMap((column) => column.contacts.map(({ id }) => id)).sort(), [...leads].sort());
    assert.equal(board.reduce((sum, column) => sum + column.total, 0), leads.length);
  }

  const proposal = { ...scope, stage: "PROPOSAL" } as const;
  const proposalTotals = (await loadCrmBoardFilterCounts(proposal, now)).map(({ total }) => total);
  assert.deepEqual(proposalTotals, [0, 1, 0]);

  const allProfiles = await loadCrmBoard({ workspaceId: main.workspace, filter: "review", now, page: 1 });
  assert.deepEqual(allProfiles.flatMap((column) => column.contacts.map(({ id }) => id)).sort(),
    ["crm-extra-review", "crm-review"]);
  console.log("CRM: filtros conferidos por perfil, etapa e workspace.");
}

const origin = "http://127.0.0.1:3000";

async function signInFixture(email: string, password: string) {
  const csrf = await fetch(origin + "/api/auth/csrf");
  assert.equal(csrf.status, 200);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  const csrfCookies = csrf.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]).join("; ");
  const login = await fetch(origin + "/api/auth/callback/credentials", {
    method: "POST",
    redirect: "manual",
    headers: { cookie: csrfCookies },
    body: new URLSearchParams({ csrfToken, email, password, callbackUrl: origin + "/crm" }),
  });
  const session = login.headers.getSetCookie().find((cookie) => cookie.startsWith("authjs.session-token="));
  assert.ok(session, "The fixture user must be able to sign in using the existing password login");

  return session.split(";", 1)[0];
}

async function verifyBoardPage(email: string, password: string) {
  const cookie = await signInFixture(email, password);
  const params = new URLSearchParams({ conta: main.account, etapa: "PROPOSAL", pendencia: "review" });
  const response = await fetch(origin + "/crm?" + params, {
    redirect: "manual", headers: { cookie },
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes("Envios em revisão"), "The CRM page must render the review filter");
  assert.ok(html.includes("crm-review"), "The selected profile must display its lead awaiting review");
  assert.ok(!html.includes("crm-extra-review"), "A lead from a different profile must stay out of the filtered page");
  assert.ok(!html.includes(main.contact), "A lead in another stage must stay out of the filtered page");
  console.log("CRM: página autenticada exibiu apenas os leads do perfil e da etapa selecionados.");
}

async function verifyPlatform(ownerEmail: string, ownerPassword: string) {
  const operator = await prisma.user.create({
    data: {
      id: "crm-ci-platform-operator", name: "Operador fictício",
      email: "operador-ci@example.com", passwordHash: await hashPassword(ownerPassword),
    },
  });
  const account = await prisma.user.create({
    data: {
      id: "crm-ci-member", name: "Membro fictício",
      email: "membro-ci@example.com", passwordHash: await hashPassword(ownerPassword),
      workspaceMembers: { create: { workspaceId: main.workspace, role: "MEMBER" } },
    },
  });
  const owner = await signInFixture(ownerEmail, ownerPassword);
  const member = await signInFixture(account.email!, ownerPassword);
  const cookie = await signInFixture(operator.email!, ownerPassword);
  const fromBrowser = (path: string, session = cookie) => fetch(origin + path, {
    headers: { cookie: session },
    redirect: "manual",
  });
  const forbidden = await fromBrowser("/admin", owner);
  assert.ok(![...forbidden.headers].some(([, value]) => value.includes("Admin do Anzol")));
  assert.ok(!(await forbidden.text()).includes(operator.email!), "Workspace owners must not see platform users");

  async function memberApi(session: string, path: string, action: "GET" | "POST", data?: object) {
    return fetch(origin + "/api/workspace/members" + path, {
      method: action,
      headers: { cookie: session, ...(data ? { "content-type": "application/json" } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
  }
  assert.equal((await memberApi(owner, "/direct-access", "POST", { email: account.email })).status, 409);
  assert.equal((await memberApi(owner, "", "POST", { email: "invite-ficticio@example.com" })).status, 200);
  const members = await (await memberApi(member, "", "GET")).json() as { data: { invitations: unknown[] } };
  assert.deepEqual(members.data.invitations, []);

  async function adminHtml(query: string) {
    const response = await fromBrowser("/admin" + query);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes("Admin do Anzol"));
    return html;
  }
  async function submit(html: string, marker: string, fields: Record<string, string>) {
    const form = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
      .map(([markup]) => markup).find((markup) => markup.includes(marker));
    const action = form?.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
    assert.ok(action, "A rendered admin form must have a valid action");
    const request = new FormData();
    request.set(action, "");
    for (const [key, value] of Object.entries(fields)) request.set(key, value);
    const response = await fetch(origin + "/admin", {
      method: "POST", headers: { cookie, origin }, body: request, redirect: "manual",
    });
    assert.equal(response.status, 303);
    assert.match(response.headers.get("location") ?? "", /result=saved/);
  }
  const userFilter = "?q=" + encodeURIComponent(account.email!);
  let admin = await adminHtml(userFilter);
  assert.ok(admin.includes(account.email!));
  await submit(admin, "Salvar nome", { userId: account.id, name: "Membro piloto" });
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: account.id } })).name, "Membro piloto");
  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId: main.workspace, userId: account.id } },
  });
  await submit(admin, "Salvar papel", { memberId: membership.id, from: "MEMBER", role: "ADMIN" });
  assert.equal((await prisma.workspaceMember.findUniqueOrThrow({ where: { id: membership.id } })).role, "ADMIN");
  await submit(admin, "Suspender acesso", { userId: account.id, change: "suspend" });
  const revoked = await (await fromBrowser("/api/auth/session", member)).json();
  assert.ok(!revoked?.user);
  admin = await adminHtml(userFilter);
  await submit(admin, "Reativar acesso", { userId: account.id, change: "resume" });
  const oldSession = await (await fromBrowser("/api/auth/session", member)).json();
  assert.ok(!oldSession?.user);
  const session = await signInFixture(account.email!, ownerPassword);
  admin = await adminHtml(userFilter);
  await submit(admin, "Salvar papel", { memberId: membership.id, from: "ADMIN", role: "VIEWER" });
  const inWorkspace = (path: string, method: string, body: object) => fetch(origin + path, {
    method, headers: { cookie: session, "content-type": "application/json" },
    body: JSON.stringify(body), redirect: "manual",
  });
  assert.equal((await inWorkspace("/api/crm", "POST", { action: "promote", contactId: main.contact })).status, 403);
  assert.equal((await inWorkspace("/api/contacts", "PATCH", { id: main.contact, tags: ["foo"] })).status, 403);
  assert.equal((await inWorkspace("/api/automations", "POST", {})).status, 403);
  assert.equal((await fromBrowser("/crm", session)).status, 200);
  admin = await adminHtml(userFilter);
  await submit(admin, "Salvar papel", { memberId: membership.id, from: "VIEWER", role: "EDITOR" });
  assert.equal((await inWorkspace("/api/automations", "POST", {})).status, 400);
  assert.equal((await inWorkspace("/api/crm", "POST", { action: "promote", contactId: main.contact })).status, 403);
  admin = await adminHtml(userFilter);
  await submit(admin, "Salvar papel", { memberId: membership.id, from: "EDITOR", role: "INBOX_AGENT" });
  assert.equal((await inWorkspace("/api/crm", "POST", { action: "promote", contactId: main.contact })).status, 200);
  assert.equal((await inWorkspace("/api/automations", "POST", {})).status, 403);

  const dateInBrasilia = (offsetMinutes: number) =>
    new Date(Date.now() + (offsetMinutes - 3 * 60) * 60_000).toISOString().slice(0, 16);
  const title = "Oferta fictícia para o workspace de teste";
  await submit(admin, "Salvar rascunho", {
    title, message: "Conteúdo fictício", href: "/dashboard", workspaceId: main.workspace,
    startsAt: dateInBrasilia(-5), endsAt: dateInBrasilia(20),
  });
  const offer = await prisma.platformOffer.findFirstOrThrow({ where: { title } });
  assert.equal(offer.enabled, false);
  const dashboard = async () => (await fromBrowser("/dashboard", owner)).text();
  assert.ok(!(await dashboard()).includes(title));
  admin = await adminHtml("");
  await submit(admin, ">Publicar<", { offerId: offer.id, change: "publish" });
  assert.ok((await dashboard()).includes(title));
  const sendOfferEvent = (session: string, event: "view" | "click") => fetch(origin + "/api/platform/offer", {
    method: "POST", headers: { cookie: session, "content-type": "application/json" },
    body: JSON.stringify({ offerId: offer.id, event }),
  });
  assert.equal((await sendOfferEvent(owner, "view")).status, 204);
  assert.equal((await sendOfferEvent(owner, "view")).status, 204);
  assert.equal((await sendOfferEvent(owner, "click")).status, 204);
  assert.equal((await sendOfferEvent(cookie, "view")).status, 404);
  const activity = await prisma.platformOfferActivity.findMany({ where: { offerId: offer.id } });
  assert.equal(activity.length, 1);
  assert.ok(activity[0].clickedAt);
  assert.ok(!(await (await fromBrowser("/dashboard")).text()).includes(title));
  admin = await adminHtml("");
  await submit(admin, ">Pausar<", { offerId: offer.id, change: "pause" });
  assert.ok(!(await dashboard()).includes(title));
  assert.equal(await prisma.platformAuditEvent.count({ where: { actorUserId: operator.id } }), 10);
  const auditUrl = "/api/admin/audit/export?actor=" + encodeURIComponent(operator.name!) + "&action=offer.published";
  assert.equal((await fromBrowser(auditUrl, owner)).status, 404);
  const csv = await fromBrowser(auditUrl);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type") ?? "", /^text\/csv/);
  const rows = await csv.text();
  assert.ok(rows.includes("offer.published"));
  assert.ok(!rows.includes("user.suspended"));
  const controls = await adminHtml("");
  await submit(controls, "Salvar liberação", { key: "EASY_INSTAGRAM", state: "on", percent: "0" });
  await submit(controls, "Salvar acesso do workspace", { key: "EASY_INSTAGRAM", state: "on", workspaceId: main.workspace });
  const flag = await prisma.platformFeature.findUniqueOrThrow({
    where: { key: "EASY_INSTAGRAM" }, include: { overrides: true },
  });
  assert.equal(flag.percent, 0);
  assert.equal(flag.overrides[0]?.workspaceId, main.workspace);
  assert.equal(flag.overrides[0]?.enabled, true);
  console.log("Admin: autorização, auditoria, revogação de sessão e oferta por workspace conferidas.");
}

async function verifyEasyRelay() {
  const channelId = "a0600760-0582-4939-b395-d2c37beacb3e";
  const accountId = "crm-easy-fixture";
  const secret = "fixture-secret-only-for-integration";
  const ig = "990033";
  await prisma.instagramAccount.create({
    data: {
      id: accountId, workspaceId: main.workspace, instagramId: ig,
      username: "easy-fixture", accessToken: "", webhookSubscribed: true,
      easyConnection: { create: { id: channelId, signingSecret: encryptToken(secret) } },
    },
  });
  const timestamp = Date.now() - 100;
  const raw = JSON.stringify({
    platform: "instagram", account_id: channelId, external_id: ig,
    entry: { id: ig, messaging: [{
      sender: { id: "990044" }, recipient: { id: ig }, timestamp,
      message: { mid: "easy-fixture-1", text: "Teste", referral: { ref: "campanha-teste" } },
    }] },
  });
  const seconds = String(Math.floor(Date.now() / 1000));
  const sig = "t=" + seconds + ",v1=" + createHmac("sha256", secret).update(seconds + "." + raw).digest("hex");
  const send = (signature: string) => fetch(origin + "/api/webhook/easycoexistence/" + channelId, {
    method: "POST", body: raw, headers: { "x-ec-signature": signature },
  });
  assert.equal((await send("invalid")).status, 401);
  assert.equal((await send(sig)).status, 204);
  assert.equal((await send(sig)).status, 204);
  for (let n = 0; n < 60; n++) {
    if (await prisma.easyRelayJob.count({ where: { channelId, completedAt: { not: null } } })) break;
    await delay(250);
  }
  const jobs = await prisma.easyRelayJob.findMany({ where: { channelId } });
  assert.equal(jobs.length, 1);
  assert.ok(jobs[0].completedAt, "O worker precisa processar o evento Easy.");
  assert.equal(jobs[0].encrypted, null);
  const stored = await prisma.easyInstagramMessage.findMany({
    where: { instagramAccountId: accountId }, include: { contact: true },
  });
  assert.equal(stored.length, 1);
  assert.equal(stored[0].contact.inboundRef, "campanha-teste");
  assert.equal(stored[0].contact.lastInboundMessageAt?.getTime(), timestamp);
  console.log("Easy: assinatura, deduplicação, origem e janela verificadas no PostgreSQL.");
}

async function verifyDirectAttribution() {
  async function referral(referral: { ref?: string; ad_id?: string }, sender: string) {
    const body = JSON.stringify({
      object: "instagram",
      entry: [{ id: main.account, changes: [{
        field: "messaging_referral", value: { sender: { id: sender }, referral },
      }] }],
    });
    const secret = process.env.INSTAGRAM_APP_SECRET;
    assert.ok(secret);
    const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    const response = await fetch(origin + "/api/webhook", {
      method: "POST", headers: { "x-hub-signature-256": signature }, body,
    });
    assert.equal(response.status, 200);
  }
  await referral({ ref: "bio-piloto" }, "referral-test-person");
  await referral({ ref: "replay-should-not-replace-bio" }, "referral-test-person");
  await referral({ ad_id: "78901" }, "ad-test-person");
  const contact = await prisma.contact.findUniqueOrThrow({
    where: { instagramAccountId_igsid: { instagramAccountId: main.account, igsid: "referral-test-person" } },
  });
  assert.equal(contact.inboundRef, "bio-piloto");
  assert.equal(contact.lastInboundMessageAt, null);
  const report = await crmSummary(main.workspace);
  assert.deepEqual(report.origensDirect, [
    { tipo: "link", id: "bio-piloto", leads: 1 }, { tipo: "anuncio", id: "78901", leads: 1 },
  ]);
  assert.deepEqual((await crmSummary(other.workspace)).origensDirect, []);
  console.log("Direct: origem de link e anúncio conferida por webhook assinado e workspace.");
}

type ToolReply = {
  id: number;
  result?: {
    isError?: boolean;
    content?: { text: string }[];
    structuredContent?: unknown;
    tools?: { name: string; _meta?: { ui?: { resourceUri: string } } }[];
    contents?: { text: string; mimeType: string }[];
    resources?: { uri: string }[];
  };
  error?: { code: number; message: string };
};

async function verifyInstagramMcp() {
  const url = new URL(process.env.ANZOL_MCP_URL ?? "");
  const operationToken = process.env.ANZOL_MCP_CONTROL_TOKEN;
  const readToken = process.env.ANZOL_MCP_TOKEN;
  assert.equal(url.href, "http://127.0.0.1:3000/api/mcp", "Use the local fixture server.");
  assert.ok(operationToken && readToken && operationToken !== readToken);

  const version = "2026-07-28";
  let nextId = 1;
  async function rpc(secret: string, method: string, params: { name?: string; arguments?: object; uri?: string } = {}) {
    const id = nextId++;
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: "Bearer " + secret,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": version,
        "mcp-method": method,
        ...(params.name ? { "mcp-name": params.name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id, method,
        params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": version } },
      }),
    });
    assert.equal(response.status, 200, method);
    const reply = await response.json() as ToolReply;
    assert.equal(reply.id, id);
    return reply;
  }

  const invoke = async (name: string, args: object) => {
    const reply = await rpc(operationToken, "tools/call", { name, arguments: args });
    assert.ifError(reply.error);
    assert.ok(reply.result, name);
    return reply.result;
  };
  async function call<T = unknown>(name: string, args: object) {
    const result = await invoke(name, args);
    assert.notEqual(result.isError, true, result.content?.[0]?.text);
    assert.ok(result.structuredContent, name);
    return result.structuredContent as T;
  }
  async function denied(name: string, args: object, reason: RegExp) {
    const result = await invoke(name, args);
    assert.equal(result.isError, true, name);
    assert.match(result.content?.[0]?.text ?? "", reason);
  }

  assert.ok((await rpc(operationToken, "server/discover")).result, "MCP discovery");
  const readList = await rpc(readToken, "tools/list");
  assert.deepEqual(readList.result?.tools?.map(({ name }) => name), ["crm_resumo"]);
  const uri = readList.result?.tools?.[0]?._meta?.ui?.resourceUri;
  assert.ok(uri);
  assert.equal((await rpc(readToken, "resources/list")).result?.resources?.[0]?.uri, uri);
  const widget = await rpc(readToken, "resources/read", { uri });
  assert.equal(widget.result?.contents?.[0]?.mimeType, "text/html;profile=mcp-app");
  assert.match(widget.result?.contents?.[0]?.text ?? "", /ui\/notifications\/tool-result/);
  const operationList = await rpc(operationToken, "tools/list");
  for (const name of [
    "instagram_contas", "instagram_consultar", "instagram_logs", "instagram_responder",
    "instagram_campanha_criar", "instagram_campanha_editar_funil", "instagram_campanha_estado",
    "instagram_etiquetar_contato", "crm_leads", "crm_atualizar",
  ]) {
    assert.ok(operationList.result?.tools?.some((tool) => tool.name === name), name);
  }

  const readRejected = await rpc(readToken, "tools/call", {
    name: "instagram_campanha_criar", arguments: {},
  });
  assert.equal(readRejected.error?.code, -32602);
  const { accounts } = await call<{ accounts: { id: string }[] }>("instagram_contas", {});
  assert.equal(accounts.length, 2);
  assert.ok(accounts.some(({ id }) => id === main.account));
  assert.ok(accounts.every(({ id }) => id !== other.account));

  const menu = { enabled: false, message: "Como posso ajudar?", choices: [
    { label: "Catálogo", response: "Confira o catálogo de teste.", tag: "catalogo" },
  ] };
  await call("instagram_boas_vindas_configurar", { conta: main.account, fluxo: menu });
  const savedMenu = await call<{ flow: typeof menu }>("instagram_boas_vindas_consultar", { conta: main.account });
  assert.deepEqual(savedMenu.flow, menu);
  await denied("instagram_boas_vindas_consultar", { conta: other.account }, /perfil indisponível/i);

  const draft = {
    liveCommentTrigger: true,
    name: "Material fictício de homologação",
    postId: "post-de-teste-sem-conta-real",
    keywords: ["GUIA"],
    dmMessage: "Aqui está seu guia.",
    linkUrl: "https://example.com/guia-ficticio",
    openingDmMessage: "Quer receber o guia?",
    openingDmVariantB: "Quer o guia completo?",
    openingDmButtonLabel: "Quero o guia",
    requireFollow: true,
    followPromptMessage: "Siga o perfil para receber o material.",
    followPromptButtonLabel: "Já segui",
    stopOnReply: true,
    steps: [{ message: "Conseguiu acessar?", delayMinutes: 30, condition: "CLICKED" }],
  };

  await denied("instagram_campanha_criar", { conta: other.account, campanha: draft }, /Account not found/i);
  const saved = await call<{ automation: { id: string; isActive: boolean } }>(
    "instagram_campanha_criar", { conta: main.account, campanha: draft }
  );
  const campaignId = saved.automation.id;
  assert.equal(saved.automation.isActive, false);

  const steps = [
    { order: 1, message: "O link abriu para você?", delayMinutes: 30, condition: "NOT_CLICKED",
      messageB: "Quer ajuda para abrir o guia?", delayMinutesB: 45, conditionB: "ALWAYS" },
    { order: 2, message: "Conseguiu usar o guia?", delayMinutes: 60, condition: "CLICKED",
      messageB: null, delayMinutesB: null, conditionB: null },
  ];
  await call("instagram_campanha_editar_funil", {
    conta: main.account, id: campaignId,
    funil: { bonusMessageB: "Aqui está a versão completa do guia.", steps: steps.map(
      ({ message, delayMinutes, condition, messageB, delayMinutesB, conditionB }) =>
        ({ message, delayMinutes, condition, messageB, delayMinutesB, conditionB }),
    ) },
  });
  const { automation } = await call<{
    automation: { liveCommentTriggerEnabled: boolean; requireFollow: boolean; stopOnReply: boolean; bonusMessageB: string; steps: typeof steps };
  }>("instagram_consultar", { conta: main.account, recurso: "automations", id: campaignId });
  assert.equal(automation.liveCommentTriggerEnabled, true);
  assert.equal(automation.requireFollow, true);
  assert.equal(automation.stopOnReply, true);
  assert.equal(automation.bonusMessageB, "Aqui está a versão completa do guia.");
  assert.deepEqual(automation.steps, steps);
  const experimentCampaign = await prisma.automation.findUniqueOrThrow({ where: { id: campaignId } });
  const openingTest = openingTestKey(experimentCampaign);
  assert.ok(openingTest);
  await prisma.dmLog.create({ data: {
    workspaceId: main.workspace, instagramAccountId: main.account, automationId: campaignId,
    commenterId: "experiment-ci", commentText: "GUIA", commentId: "experiment-comment-ci", status: "SENT",
    openingTestKey: openingTest, openingVariant: "A", openingTappedAt: new Date(),
  } });
  await prisma.dmLog.createMany({ data: [
    { commentId: "experiment-bonus-ci", experimentStage: "BONUS" as const },
    { commentId: "experiment-follow-up-ci", experimentStage: "FOLLOW_UP" as const },
  ].map((outcome) => ({
    ...outcome,
    workspaceId: main.workspace, instagramAccountId: main.account, automationId: campaignId,
    commenterId: "experiment-b-ci", commentText: "(teste A/B)", status: "SENT",
    openingTestKey: openingTest, openingVariant: "B",
  })) });
  const experiment = await call<{
    variacoes: { variant: string; sent: number; taps: number; bonuses: number; followUps: number }[];
  }>("instagram_campanha_teste_ab", { id: campaignId });
  assert.deepEqual(experiment.variacoes.map(({ variant, sent, taps, bonuses, followUps }) =>
    [variant, sent, taps, bonuses, followUps]), [
    ["A", 1, 1, 0, 0], ["B", 0, 0, 1, 1],
  ]);
  await denied("instagram_campanha_editar_funil", {
    conta: main.account, id: campaignId, funil: { steps: [{ message: "Fora do prazo", delayMinutes: 1441 }] },
  }, /alterações|1440/i);
  await denied("instagram_campanha_editar_funil", {
    conta: main.account, id: campaignId, funil: { steps: [
      { message: "Passo A", delayMinutes: 20, delayMinutesB: 1400 },
      { message: "Passo B", delayMinutes: 60 },
    ] },
  }, /24h/i);
  await call("instagram_campanha_estado", { conta: main.account, id: campaignId, estado: "ativar" });
  assert.equal((await prisma.automation.findUniqueOrThrow({ where: { id: campaignId } })).isActive, true);
  await call("instagram_campanha_estado", { conta: main.account, id: campaignId, estado: "pausar" });
  assert.equal((await prisma.automation.findUniqueOrThrow({ where: { id: campaignId } })).isActive, false);

  const board = await call<{ etapas: { contacts: { id: string }[] }[] }>("crm_leads", { perfilId: main.account });
  const ids = board.etapas.flatMap(({ contacts }) => contacts.map(({ id }) => id));
  assert.ok(ids.includes(main.contact));
  assert.ok(!ids.includes(other.contact));
  await denied("crm_atualizar", {
    acao: { action: "stage", contactId: other.contact, previous: null, stage: "PROPOSAL" },
  }, /Contato não encontrado/i);
  await call("crm_atualizar", { acao: { action: "stage", contactId: main.contact, previous: null, stage: "PROPOSAL" } });
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: main.contact } })).crmStage, "PROPOSAL");

  const dueAt = new Date(Date.now() + 60 * 60_000).toISOString();
  await denied("crm_atualizar", {
    acao: { action: "schedule", contactId: main.contact, dueAt, automatic: true, message: "Retorno fictício fora da janela" },
  }, /janela de 24 horas/i);
  await denied("instagram_responder", {
    conta: main.account, id: main.contact, destino: "direct", mensagem: "Direct fictício fora da janela",
  }, /Messaging window closed/i);

  const nextContact = "crm-future";
  const previousTask = await prisma.crmFollowUp.findFirstOrThrow({ where: { contactId: nextContact } });
  const inbound = new Date();
  await prisma.contact.update({
    where: { id: nextContact }, data: { lastInboundAt: inbound, lastInboundMessageAt: inbound },
  });
  await call("crm_atualizar", { acao: { action: "finish", contactId: nextContact, followUpId: previousTask.id } });
  await call("crm_atualizar", {
    acao: { action: "schedule", contactId: nextContact, dueAt, automatic: true, message: "Retorno fictício no prazo" },
  });
  const future = await prisma.crmFollowUp.findFirstOrThrow({ where: { contactId: nextContact, status: "SCHEDULED" } });
  await call("crm_atualizar", { acao: { action: "pause", contactId: nextContact, paused: true } });
  assert.equal((await prisma.crmFollowUp.findUniqueOrThrow({ where: { id: future.id } })).status, "CANCELLED");

  console.log("MCP por HTTP: campanha, estado, CRM, janela e isolamento confirmados com dados fictícios.");
}

async function verify() {
  const email = "crm-ci@example.com";
  const password = randomUUID();
  const user = await prisma.user.create({
    data: { name: "Equipe fictícia", email, passwordHash: await hashPassword(password) },
  });
  const now = new Date();
  for (const tenant of [main, other]) {
    await prisma.workspace.create({
      data: { id: tenant.workspace, name: tenant.workspace, ownerId: user.id },
    });
    await prisma.instagramAccount.create({
      data: {
        id: tenant.account, workspaceId: tenant.workspace, instagramId: tenant.account,
        username: tenant.account, accessToken: "fake-token-never-sent",
      },
    });
    await prisma.contact.create({
      data: {
        id: tenant.contact, workspaceId: tenant.workspace, instagramAccountId: tenant.account,
        igsid: tenant.contact, lastInboundAt: now, lastInboundMessageAt: now,
        sourceMediaId: tenant === main ? "reel-do-piloto" : "reel-fora-do-escopo",
      },
    });
  }
  await prisma.workspaceMember.create({ data: { workspaceId: main.workspace, userId: user.id } });

  const dueAt = new Date(now.getTime() + 5 * 60_000).toISOString();
  const schedule = { action: "schedule", contactId: main.contact, dueAt, automatic: true, message: "Catálogo fictício" } as const;
  assert.equal((await updateCrm(other.workspace, schedule)).status, 404);
  const results = await Promise.all([updateCrm(main.workspace, schedule), updateCrm(main.workspace, schedule)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal((await updateCrm(main.workspace, { action: "promote", contactId: main.contact })).status, 200);

  // Simulate an expired verified Instagram window without any live credentials.
  await prisma.contact.update({
    where: { id: main.contact },
    data: { lastInboundMessageAt: new Date(now.getTime() - 25 * 3_600_000) },
  });
  await prisma.crmFollowUp.updateMany({
    where: { contactId: main.contact, status: "SCHEDULED" },
    data: { dueAt: new Date(now.getTime() - 10_000) },
  });
  const followUp = { where: { contactId: main.contact } };
  const deadline = Date.now() + 65_000;
  let review = await prisma.crmFollowUp.findFirstOrThrow(followUp);
  while ((review.status === "SCHEDULED" || review.status === "SENDING") && Date.now() < deadline) {
    await delay(1000);
    review = await prisma.crmFollowUp.findFirstOrThrow(followUp);
  }
  assert.equal(review.status, "TASK", "Worker did not convert the overdue follow-up into a task");
  assert.match(review.reason ?? "", /janela do Instagram fechou/i);
  assert.equal(review.metaMessageId, null);

  await verifyBoardFilters(user.id, now);
  await verifyBoardPage(email, password);
  await verifyInstagramMcp();
  await verifyPlatform(email, password);
  await verifyDirectAttribution();
  await verifyEasyRelay();

  const report = await crmSummary(main.workspace);
  assert.deepEqual(report.publicacoes, [{ idPublicacao: "reel-do-piloto", leads: 1 }]);
  assert.ok(report.retornos.some((item) => item.status === "TASK" && item.total === 1));
  console.log("PostgreSQL: isolamento, um retorno por lead e conversão em tarefa pelo worker verificados.");
}

verify().finally(() => prisma.$disconnect()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
