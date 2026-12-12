/** `amostra` é só para pintar o botão do seletor; a cor real vem do CSS. */
export const ACENTOS = [
  { id: "gelo", nome: "Gelo", amostra: "#BFD3FF" },
  { id: "ambar", nome: "Âmbar", amostra: "#FFB36B" },
  { id: "oceano", nome: "Oceano", amostra: "#7FD6E0" },
  { id: "menta", nome: "Menta", amostra: "#7FE0B0" },
  { id: "coral", nome: "Coral", amostra: "#FF9A8A" },
  { id: "violeta", nome: "Violeta", amostra: "#C9B5FF" },
] as const;
export type Acento = (typeof ACENTOS)[number]["id"];
export const ACENTO_IDS = ACENTOS.map((a) => a.id) as [Acento, ...Acento[]];

export interface Aparencia { acento: Acento }

export function normalizarAparencia(dados: { uiAcento?: string | null }): Aparencia {
  const acento = ACENTOS.find((item) => item.id === dados.uiAcento)?.id ?? "gelo";
  return { acento };
}
