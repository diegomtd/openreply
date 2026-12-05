import { createHash, timingSafeEqual } from "crypto";

export const AGENT_TOKEN_MIN_LENGTH = 32;

export type AgentAuthResult =
  | { ok: true; readWorkspaceId?: string }
  | { ok: false; status: 401 | 503; error: string };

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function isConfigured(token: string | undefined): token is string {
  return Boolean(token && token.length >= AGENT_TOKEN_MIN_LENGTH);
}

export function checkAgentAuth(
  authorizationHeader: string | null,
  configuredToken: string | undefined = process.env.OPENREPLY_AGENT_TOKEN,
  readToken: string | undefined = process.env.OPENREPLY_AGENT_READ_TOKEN,
  readWorkspaceId = process.env.OPENREPLY_AGENT_READ_WORKSPACE_ID?.trim(),
): AgentAuthResult {
  if (!isConfigured(configuredToken) && !(isConfigured(readToken) && readWorkspaceId)) {
    return { ok: false, status: 503, error: "Agent API disabled." };
  }

  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader ?? "");
  if (!match) return { ok: false, status: 401, error: "Missing bearer token." };

  const presented = digest(match[1].trim());
  if (isConfigured(readToken) && timingSafeEqual(presented, digest(readToken))) {
    return readWorkspaceId
      ? { ok: true, readWorkspaceId }
      : { ok: false, status: 401, error: "Invalid token." };
  }
  if (isConfigured(configuredToken) && timingSafeEqual(presented, digest(configuredToken))) {
    return { ok: true };
  }
  return { ok: false, status: 401, error: "Invalid token." };
}

export function isAgentReadPath(method: string, path: string[]): boolean {
  if (method !== "GET" || path[0] !== "accounts") return false;
  return path.length === 1
    || (path.length === 3 && Boolean(path[1]) && (path[2] === "media" || path[2] === "insights"));
}
