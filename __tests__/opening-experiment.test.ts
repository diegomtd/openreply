import { describe, expect, it } from "vitest";
import { chooseOpeningVariant, openingTestKey } from "../lib/funnels/opening-experiment";

const campaign = {
  id: "test-campaign",
  openingDmEnabled: true,
  openingDmMessage: "Quer o catálogo?",
  openingDmVariantB: "Posso enviar o catálogo completo?",
  openingDmButtonLabel: "Quero",
  requireFollow: false,
};

describe("Teste A/B da primeira DM", () => {
  it("mantém a variação do contato e distribui a população entre A e B", () => {
    const variants = Array.from({ length: 180 }, (_, index) => chooseOpeningVariant(campaign, "lead-" + index));
    for (const [index, choice] of variants.entries()) {
      expect(chooseOpeningVariant(campaign, "lead-" + index)).toEqual(choice);
    }
    const a = variants.filter((choice) => choice?.variant === "A").length;
    expect(a).toBeGreaterThan(50);
    expect(a).toBeLessThan(130);
  });

  it("abre uma amostra nova ao trocar a mensagem e para o teste ao desligar a abertura", () => {
    expect(openingTestKey({ ...campaign, openingDmVariantB: "Outra versão?" })).not.toBe(openingTestKey(campaign));
    expect(openingTestKey({ ...campaign, openingDmEnabled: false })).toBeNull();
    expect(openingTestKey({ ...campaign, openingDmVariantB: campaign.openingDmMessage })).toBeNull();
  });
});
