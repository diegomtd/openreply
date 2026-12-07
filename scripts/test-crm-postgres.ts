import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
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

async function verifyBoardPage(email: string, password: string) {
  const origin = "http://127.0.0.1:3000";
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

  const params = new URLSearchParams({ conta: main.account, etapa: "PROPOSAL", pendencia: "review" });
  const response = await fetch(origin + "/crm?" + params, {
    redirect: "manual", headers: { cookie: session.split(";", 1)[0] },
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes("Envios em revisão"), "The CRM page must render the review filter");
  assert.ok(html.includes("crm-review"), "The selected profile must display its lead awaiting review");
  assert.ok(!html.includes("crm-extra-review"), "A lead from a different profile must stay out of the filtered page");
  assert.ok(!html.includes(main.contact), "A lead in another stage must stay out of the filtered page");
  console.log("CRM: página autenticada exibiu apenas os leads do perfil e da etapa selecionados.");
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

  const report = await crmSummary(main.workspace);
  assert.deepEqual(report.publicacoes, [{ idPublicacao: "reel-do-piloto", leads: 1 }]);
  assert.ok(report.retornos.some((item) => item.status === "TASK" && item.total === 1));
  console.log("PostgreSQL: isolamento, um retorno por lead e conversão em tarefa pelo worker verificados.");
}

verify().finally(() => prisma.$disconnect()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
