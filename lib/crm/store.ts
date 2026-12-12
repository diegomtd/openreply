import { z } from "zod";
import type { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/client";
import {
  CRM_BOARD_FILTERS,
  CRM_OPEN_FOLLOW_UP,
  CRM_STAGES,
  crmWindow,
  isClosedStage,
  type CrmBoardFilter,
  type CrmStage,
} from "./policy";

const PAGE_SIZE = 15;

function leads(workspaceId: string, instagramAccountId?: string): Prisma.ContactWhereInput {
  return {
    workspaceId,
    instagramAccount: { workspaceId },
    ...(instagramAccountId ? { instagramAccountId } : {}),
    OR: [
      { lastInboundAt: { not: null } }, { crmStage: { not: null } },
      { inboundRef: { not: null } }, { inboundAdId: { not: null } },
    ],
  };
}

function stageWhere(stage: CrmStage): Prisma.ContactWhereInput {
  return stage === "NEW" ? { OR: [{ crmStage: null }, { crmStage: stage }] } : { crmStage: stage };
}

type CrmBoardScope = {
  workspaceId: string;
  instagramAccountId?: string;
  stage?: CrmStage;
};

function boardFilters(now: Date) {
  return {
    overdue: {
      crmFollowUps: { some: { status: { in: ["SCHEDULED", "TASK"] }, dueAt: { lte: now } } },
    },
    review: { crmFollowUps: { some: { status: "REVIEW" } } },
    unassigned: {
      crmAssigneeId: null,
      OR: [{ crmStage: null }, { crmStage: { in: CRM_STAGES.filter((stage) => !isClosedStage(stage)) } }],
    },
  } satisfies Record<CrmBoardFilter, Prisma.ContactWhereInput>;
}

export async function loadCrmBoardFilterCounts(scope: CrmBoardScope, now: Date) {
  const conditions = [leads(scope.workspaceId, scope.instagramAccountId)];
  if (scope.stage) conditions.push(stageWhere(scope.stage));
  const filters = boardFilters(now);

  return Promise.all(CRM_BOARD_FILTERS.map(async (filter) => ({
    ...filter,
    total: await prisma.contact.count({ where: { AND: [...conditions, filters[filter.id]] } }),
  })));
}

export async function loadCrmBoard(args: CrmBoardScope & {
  filter?: CrmBoardFilter;
  now?: Date;
  page: number;
}) {
  const scope = leads(args.workspaceId, args.instagramAccountId);
  const where = args.filter ? { AND: [scope, boardFilters(args.now ?? new Date())[args.filter]] } : scope;
  const grouped = await prisma.contact.groupBy({ by: ["crmStage"], where, _count: true });
  const stages = args.stage ? [args.stage] : CRM_STAGES;
  return Promise.all(stages.map(async (stage) => {
    const total = grouped.reduce(
      (count, row) => count + ((row.crmStage ?? "NEW") === stage ? row._count : 0), 0,
    );
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = args.stage ? Math.min(args.page, pageCount) : 1;
    const contacts = await prisma.contact.findMany({
      where: { AND: [where, stageWhere(stage)] },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true, igsid: true, username: true, name: true, instagramAccountId: true,
        lastInboundMessageAt: true, crmStage: true, crmPaused: true, crmAssigneeId: true,
        sourceMediaId: true, inboundRef: true, inboundAdId: true, welcomeSelection: true, optedOut: true,
        instagramAccount: { select: { username: true, tokenInvalidAt: true, easyConnection: { select: { id: true } } } },
        sourceAutomation: { select: { name: true, postId: true, postUrl: true } },
        crmFollowUps: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { id: true, status: true, automatic: true, dueAt: true, reason: true, message: true },
        },
      },
    });
    return { stage, total, page, pageCount, contacts };
  }));
}

export async function crmSummary(workspaceId: string) {
  const where = leads(workspaceId);
  const [stages, followUps, sources, links, ads] = await Promise.all([
    prisma.contact.groupBy({ by: ["crmStage"], where, _count: true }),
    prisma.crmFollowUp.groupBy({
      by: ["status"],
      where: { contact: where, status: { in: [...CRM_OPEN_FOLLOW_UP] } },
      _count: true,
    }),
    prisma.contact.groupBy({
      by: ["sourceMediaId"],
      where: { ...where, sourceMediaId: { not: null } },
      _count: { sourceMediaId: true },
      orderBy: [{ _count: { sourceMediaId: "desc" } }, { sourceMediaId: "asc" }],
      take: 10,
    }),
    prisma.contact.groupBy({
      by: ["inboundRef"],
      where: { ...where, inboundRef: { not: null }, inboundAdId: null },
      _count: { inboundRef: true },
      orderBy: [{ _count: { inboundRef: "desc" } }, { inboundRef: "asc" }],
      take: 10,
    }),
    prisma.contact.groupBy({
      by: ["inboundAdId"],
      where: { ...where, inboundAdId: { not: null } },
      _count: { inboundAdId: true },
      orderBy: [{ _count: { inboundAdId: "desc" } }, { inboundAdId: "asc" }],
      take: 10,
    }),
  ]);
  return {
    etapas: CRM_STAGES.map((stage) => ({
      etapa: stage,
      leads: stages.reduce(
        (count, row) => count + ((row.crmStage ?? "NEW") === stage ? row._count : 0), 0,
      ),
    })),
    retornos: CRM_OPEN_FOLLOW_UP.map((status) => ({
      status,
      total: followUps.find((row) => row.status === status)?._count ?? 0,
    })),
    origensDirect: [
      ...links.map((row) => ({ tipo: "link", id: row.inboundRef, leads: row._count.inboundRef })),
      ...ads.map((row) => ({ tipo: "anuncio", id: row.inboundAdId, leads: row._count.inboundAdId })),
    ],
    publicacoes: sources.map((row) => ({
      idPublicacao: row.sourceMediaId,
      leads: row._count.sourceMediaId,
    })),
  };
}

const contactId = z.string().min(1).max(128);
export const crmAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("promote"), contactId }),
  z.object({ action: z.literal("stage"), contactId, stage: z.enum(CRM_STAGES), previous: z.enum(CRM_STAGES).nullable() }),
  z.object({ action: z.literal("assign"), contactId, assigneeId: contactId.nullable() }),
  z.object({ action: z.literal("pause"), contactId, paused: z.boolean() }),
  z.object({
    action: z.literal("schedule"), contactId,
    dueAt: z.iso.datetime({ offset: true }),
    automatic: z.boolean(),
    message: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal("finish"), contactId, followUpId: contactId }),
]);

type Result = { status: number; error?: string };
const ok = (): Result => ({ status: 200 });
const conflict = (error: string): Result => ({ status: 409, error });

export async function updateCrm(workspaceId: string, action: z.infer<typeof crmAction>): Promise<Result> {
  try {
    return await prisma.$transaction(async (tx) => {
      const where = {
        id: action.contactId, workspaceId, instagramAccount: { workspaceId },
      };
      const contact = await tx.contact.findFirst({
        where,
        select: {
          crmStage: true, crmPaused: true, optedOut: true, lastInboundAt: true, lastInboundMessageAt: true,
          instagramAccount: { select: { workspace: { select: { commercialPlan: true } }, tokenInvalidAt: true, easyConnection: { select: { id: true } } } },
        },
      });
      if (!contact) return { status: 404, error: "Contato não encontrado." };

      if (action.action === "promote") {
        await tx.contact.updateMany({
          where: { ...where, crmStage: null, lastInboundAt: null },
          data: { crmStage: "NEW" },
        });
        return ok();
      }
      if (!contact.crmStage && !contact.lastInboundAt) {
        return conflict("Adicione o contato ao CRM antes de gerenciar o lead.");
      }

      if (action.action === "stage") {
        if (contact.crmStage !== action.previous) return conflict("A etapa mudou. Atualize o painel.");
        if ((contact.crmStage ?? "NEW") === action.stage) return ok();
        const result = await tx.contact.updateMany({
          where: { ...where, crmStage: action.previous }, data: { crmStage: action.stage },
        });
        if (!result.count) return conflict("A etapa mudou. Atualize o painel.");
        await tx.crmFollowUp.updateMany({
          where: { contactId: action.contactId, status: "SCHEDULED" },
          data: { status: "CANCELLED", reason: "A etapa do lead mudou." },
        });
        return ok();
      }

      if (action.action === "assign") {
        const valid = !action.assigneeId || await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId: action.assigneeId } },
          select: { id: true },
        });
        if (!valid) return { status: 400, error: "Selecione alguém deste workspace." };
        await tx.contact.updateMany({ where, data: { crmAssigneeId: action.assigneeId } });
        return ok();
      }

      if (action.action === "pause") {
        await tx.contact.updateMany({ where, data: { crmPaused: action.paused } });
        if (action.paused) {
          await tx.crmFollowUp.updateMany({
            where: { contactId: action.contactId, status: "SCHEDULED", automatic: true },
            data: { status: "CANCELLED", reason: "Atendimento humano assumiu o lead." },
          });
        }
        return ok();
      }

      if (action.action === "finish") {
        const { count } = await tx.crmFollowUp.updateMany({
          where: {
            id: action.followUpId, contactId: action.contactId,
            status: { in: ["SCHEDULED", "TASK", "REVIEW"] },
          },
          data: { status: "DONE" },
        });
        return count ? ok() : conflict("Este retorno já foi processado ou está em envio.");
      }

      if (isClosedStage(contact.crmStage)) return conflict("Reabra a negociação para agendar um retorno.");
      const now = new Date();
      const dueAt = new Date(action.dueAt);
      if (!(dueAt > now)) return { status: 400, error: "Escolha um horário futuro." };

      if (action.automatic) {
        if (contact.instagramAccount.workspace.commercialPlan === "ESSENCIAL") return conflict("O plano Essencial inclui tarefas. Para automatizar o retorno, use o Vendas.");
        if (contact.instagramAccount.easyConnection) {
          return conflict("Agende uma tarefa de retorno para perfis EasyCoexistence. Os retornos automáticos são configurados no fluxo do provedor.");
        }
        const window = crmWindow(contact.lastInboundMessageAt, now);
        if (!window.open || !window.closesAt || dueAt >= window.closesAt) {
          return conflict("A mensagem precisa sair dentro da janela de 24 horas. Agende uma tarefa para outro horário.");
        }
        if (contact.crmPaused || contact.optedOut || contact.instagramAccount.tokenInvalidAt || !action.message) {
          return conflict("Confira a conexão, a pausa do contato e o texto do retorno.");
        }
      }

      // Serialize scheduling with stage changes, human takeover and webhook updates.
      const { count } = await tx.contact.updateMany({
        where: {
          ...where, crmStage: contact.crmStage, crmPaused: contact.crmPaused,
          optedOut: contact.optedOut, lastInboundAt: contact.lastInboundAt,
          lastInboundMessageAt: contact.lastInboundMessageAt,
        },
        data: { updatedAt: now },
      });
      if (!count) return conflict("O contato mudou durante o agendamento. Atualize o painel.");

      await tx.crmFollowUp.create({
        data: {
          contactId: action.contactId, dueAt, automatic: action.automatic,
          message: action.message ?? null, stage: contact.crmStage, inboundAt: contact.lastInboundAt,
        },
      });
      return { status: 201 };
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return conflict("Já existe um retorno pendente para este lead.");
    }
    throw error;
  }
}
