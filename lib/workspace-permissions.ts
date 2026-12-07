import type { WorkspaceRole } from "@/app/generated/prisma/client";

export const WORKSPACE_TEAM_ROLES = ["MEMBER", "EDITOR", "INBOX_AGENT", "VIEWER", "ADMIN"] as const;
export type WorkspaceTeamRole = (typeof WORKSPACE_TEAM_ROLES)[number];

export const WORKSPACE_ROLE_LABELS: Record<WorkspaceRole, string> = {
  OWNER: "Proprietário",
  ADMIN: "Administrador",
  MEMBER: "Membro",
  EDITOR: "Editor de campanhas",
  INBOX_AGENT: "Atendente do Direct",
  VIEWER: "Leitor",
};

export function canEditCampaigns(role: WorkspaceRole) {
  return role === "OWNER" || role === "ADMIN" || role === "EDITOR";
}

export function canOperateInbox(role: WorkspaceRole) {
  return role === "OWNER" || role === "ADMIN" || role === "MEMBER" || role === "INBOX_AGENT";
}

export function canGrantWorkspaceRole(actor: WorkspaceRole, role: WorkspaceRole) {
  return role !== "OWNER" && (actor === "OWNER" || (actor === "ADMIN" && role !== "ADMIN"));
}
