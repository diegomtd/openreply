import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn(),
  getContext: vi.fn(),
  canManage: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  prisma: { instagramAccount: { deleteMany: mocks.deleteMany } },
}));

vi.mock("@/lib/workspace-access", () => ({
  getCurrentWorkspaceContext: mocks.getContext,
  canManageWorkspace: mocks.canManage,
}));

import { POST } from "@/app/api/instagram/disconnect/route";

function request(body: string): NextRequest {
  return new NextRequest("http://localhost/api/instagram/disconnect", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getContext.mockResolvedValue({ workspaceId: "workspace-a", role: "OWNER" });
  mocks.canManage.mockReturnValue(true);
  mocks.deleteMany.mockResolvedValue({ count: 1 });
});

describe("disconnect Instagram", () => {
  it.each(["{}", '{"instagramAccountId":""}', '{"instagramAccountId":"   "}', "invalid json"])(
    "does not delete any account when the account ID is missing or invalid: %s",
    async (body) => {
      const response = await POST(request(body));

      expect(response.status).toBe(400);
      expect(mocks.deleteMany).not.toHaveBeenCalled();
    }
  );

  it("limits deletion to the selected account and its workspace", async () => {
    const response = await POST(request('{"instagramAccountId":"account-1"}'));

    expect(response.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { workspaceId: "workspace-a", id: "account-1", accessToken: { not: "" } },
    });
  });

  it("does not delete accounts for a member without management permission", async () => {
    mocks.canManage.mockReturnValue(false);

    const response = await POST(request('{"instagramAccountId":"account-1"}'));

    expect(response.status).toBe(403);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });
});
