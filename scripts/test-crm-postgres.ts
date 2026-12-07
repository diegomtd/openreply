import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "../lib/db/client";
import { crmSummary, updateCrm } from "../lib/crm/store";

const main = { workspace: "crm-ci-a", account: "crm-ig-a", contact: "crm-contact-a" };
const other = { workspace: "crm-ci-b", account: "crm-ig-b", contact: "crm-contact-b" };

async function verify() {
  const user = await prisma.user.create({ data: { name: "Equipe fictícia" } });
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

  const report = await crmSummary(main.workspace);
  assert.deepEqual(report.publicacoes, [{ idPublicacao: "reel-do-piloto", leads: 1 }]);
  assert.ok(report.retornos.some((item) => item.status === "TASK" && item.total === 1));
  console.log("PostgreSQL: isolamento, um retorno por lead e conversão em tarefa pelo worker verificados.");
}

verify().finally(() => prisma.$disconnect()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
