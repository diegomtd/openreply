export const deliveryIssueFilters = [
  ["FAILED", "Falha de envio"],
  ["SKIPPED_RATE_LIMIT", "Limite do Instagram"],
  ["SKIPPED_PLAN_LIMIT", "Limite de uso"],
  ["SKIPPED_OPTED_OUT", "Descadastro"],
  ["SKIPPED_COOLDOWN", "Intervalo de envio"],
] as const;

export function deliveryIssue(status: string, error: string | null) {
  if (status !== "FAILED") {
    return {
      stage: "Regras do fluxo",
      reason: deliveryIssueFilters.find(([key]) => status === key)?.[1] ?? "Envio pulado",
    };
  }
  const detail = error?.toLowerCase() ?? "";
  if (/token|credential|credencial|permission|permissão/.test(detail)) {
    return { stage: "Conexão", reason: "Confira a credencial e as permissões do perfil." };
  }
  if (/window|janela/.test(detail)) {
    return { stage: "Janela do Direct", reason: "Aguarde uma interação elegível do contato." };
  }
  if (/rate limit|limite/.test(detail)) {
    return { stage: "Fila", reason: "Confira os limites e o ritmo da campanha." };
  }
  const code = /meta api error (\d{1,6})/.exec(detail)?.[1];
  return { stage: "Entrega", reason: code ? "A Meta retornou o código " + code + "." : "Confira o registro do envio e o estado do perfil." };
}
