import { describe, expect, it } from "vitest";
import { simulateCampaign, type CampaignSimulation } from "@/lib/funnels/simulation";

const config: CampaignSimulation = {
  requireFollow: true, openingDmEnabled: true, stopOnReply: true,
  steps: [
    { message: "Lembrete", delayMinutes: 30, condition: "NOT_CLICKED" },
    { message: "Tudo certo com o acesso?", delayMinutes: 30, condition: "CLICKED" },
  ],
};

describe("campaign simulation", () => {
  it("keeps the bonus pending while follow status is unknown", () => {
    expect(simulateCampaign(config, "unknown_follow").map(({ outcome }) => outcome)).toEqual(["send", "wait"]);
  });
  it("does not simulate an extra Direct from a comment alone", () => {
    expect(simulateCampaign({ ...config, openingDmEnabled: false, requireFollow: false }, "no_interaction")
      .map(({ outcome }) => outcome)).toEqual(["bonus", "wait"]);
  });
  it("selects the right step and accumulates delays", () => {
    expect(simulateCampaign(config, "clicked").slice(2)).toMatchObject([
      { outcome: "skip", minutesAfterBonus: 30 },
      { outcome: "send", minutesAfterBonus: 60, message: "Tudo certo com o acesso?" },
    ]);
  });
  it.each(["replied", "expired"] as const)("ends the sequence on %s", (scenario) => {
    expect(simulateCampaign(config, scenario).map(({ outcome }) => outcome)).toEqual(["send", "bonus", "stop"]);
  });
  it("respects an opt-out before the first message", () => {
    expect(simulateCampaign(config, "opted_out")[0].outcome).toBe("stop");
  });
});
