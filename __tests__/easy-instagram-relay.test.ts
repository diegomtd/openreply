import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { easyRelayEnvelope, readEasyRelayBody, verifyEasyRelay } from "@/lib/easy-instagram/relay";

const channel = "a0600760-0582-4939-b395-d2c37beacb3e";
const packet = { platform: "instagram", account_id: channel, external_id: "123", entry: {
  id: "123", messaging: [{ sender: { id: "456" }, recipient: { id: "123" }, timestamp: 1_796_760_000_000,
    message: { mid: "example", text: "Quero o catálogo" } }],
} };
const now = 1_796_760_000_000;
const body = JSON.stringify(packet);
const secret = "fixture-signing-key";
function header(raw: string, timestamp: number) {
  const seconds = String(timestamp / 1000);
  return "t=" + seconds + ",v1=" + createHmac("sha256", secret).update(seconds + "." + raw).digest("hex");
}

describe("EasyCoexistence Instagram relay", () => {
  it("accepts the signed body in its original encoding and a recent timestamp", () => {
    expect(easyRelayEnvelope.safeParse(packet).success).toBe(true);
    expect(verifyEasyRelay(body, header(body, now), secret, now)).toBe(true);
    expect(verifyEasyRelay(body, header(body, now), "other-channel-secret", now)).toBe(false);
    expect(verifyEasyRelay(body + "\n", header(body, now), secret, now)).toBe(false);
  });

  it("rejects expired deliveries, malformed signatures and events from other platforms", () => {
    expect(verifyEasyRelay(body, header(body, now - 301_000), secret, now)).toBe(false);
    expect(verifyEasyRelay(body, "t=1796760000,v1=abc", secret, now)).toBe(false);
    expect(easyRelayEnvelope.safeParse({ ...packet, platform: "whatsapp" }).success).toBe(false);
  });

  it("reads the raw request and bounds its size", async () => {
    expect(await readEasyRelayBody(new Request("https://example.test", { method: "POST", body }))).toBe(body);
    expect(await readEasyRelayBody(new Request("https://example.test", { method: "POST", body: "x".repeat(900_000) }))).toBeNull();
  });
});
