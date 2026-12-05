import { describe, expect, it } from "vitest";
import { checkAgentAuth, isAgentReadPath } from "@/lib/agent/auth";

const full = "f".repeat(40);
const read = "r".repeat(40);
const workspace = "workspace-pilot";

describe("chave de leitura do agente", () => {
  it("exige workspace configurado e restringe a chave de leitura a ele", () => {
    expect(checkAgentAuth("Bearer " + read, full, read, workspace)).toEqual({
      ok: true,
      readWorkspaceId: workspace,
    });
    expect(checkAgentAuth("Bearer " + read, full, read, "")).toMatchObject({ ok: false, status: 401 });
  });

  it("mantém o acesso existente e não amplia uma chave usada nos dois modos", () => {
    expect(checkAgentAuth("Bearer " + full, full, read, workspace)).toEqual({ ok: true });
    expect(checkAgentAuth("Bearer " + read, read, read, workspace)).toMatchObject({ readWorkspaceId: workspace });
  });

  it("autoriza apenas as rotas de consulta usadas pelo CLI", () => {
    expect(isAgentReadPath("GET", ["accounts"])).toBe(true);
    expect(isAgentReadPath("GET", ["accounts", "conta-piloto", "media"])).toBe(true);
    expect(isAgentReadPath("GET", ["accounts", "conta-piloto", "insights"])).toBe(true);
    for (const path of [
      ["logs"],
      ["accounts", "conta-piloto", "conversations"],
      ["accounts", "conta-piloto", "contacts"],
      ["accounts", "conta-piloto", "media", "subrota"],
    ]) {
      expect(isAgentReadPath("GET", path)).toBe(false);
    }
    expect(isAgentReadPath("POST", ["accounts", "conta-piloto", "media"])).toBe(false);
  });
});
