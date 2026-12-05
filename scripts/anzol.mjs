#!/usr/bin/env node
const [, , command, account, ...extra] = process.argv;

function help() {
  return [
    "Uso: node scripts/anzol.mjs <contas | midias @perfil | metricas @perfil>",
    "Ambiente: ANZOL_API_ORIGIN (origem HTTPS) e ANZOL_API_TOKEN (chave de leitura).",
  ].join("\n");
}

function requestPath() {
  if (command === "contas" && account === undefined) return "/api/agent/v1/accounts";
  if (!["midias", "metricas"].includes(command) || !account || extra.length) {
    throw new Error("Comando inválido.\n" + help());
  }
  if (!/^@?[a-z0-9_.-]{1,80}$/i.test(account) || /^\.+$/.test(account)) {
    throw new Error("Use o @ ou o identificador da conta.");
  }
  const resource = command === "midias" ? "media?limit=10&insights=0" : "insights?days=30";
  return "/api/agent/v1/accounts/" + encodeURIComponent(account) + "/" + resource;
}

function readOrigin() {
  const raw = process.env.ANZOL_API_ORIGIN;
  if (!raw) throw new Error("Defina ANZOL_API_ORIGIN.");
  let origin;
  try {
    origin = new URL(raw);
  } catch {
    throw new Error("ANZOL_API_ORIGIN inválida.");
  }
  const local = origin.hostname === "localhost" || origin.hostname === "127.0.0.1" || origin.hostname === "[::1]";
  if (origin.protocol !== "https:" && !(local && origin.protocol === "http:")) {
    throw new Error("Use HTTPS para conectar ao Anzol.");
  }
  if (origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash) {
    throw new Error("Use somente a origem do Anzol, sem caminhos ou credenciais.");
  }
  return origin;
}

async function run() {
  if (!command || command === "--help" || command === "-h") {
    console.log(help());
    return;
  }

  const path = requestPath();
  const origin = readOrigin();
  const token = process.env.ANZOL_API_TOKEN?.trim();
  if (!token || token.length < 32) throw new Error("Defina ANZOL_API_TOKEN com a chave de leitura do Anzol.");

  let response;
  try {
    response = await fetch(new URL(path, origin), {
      method: "GET",
      headers: { accept: "application/json", authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("A conexão com o Anzol falhou. Confira a origem, a rede e se a API responde sem redirecionar.");
  }
  if (!response.ok) throw new Error("A API do Anzol retornou HTTP " + response.status + ".");
  console.log(JSON.stringify(await response.json(), null, 2));
}

run().catch((failure) => {
  console.error(failure instanceof Error ? failure.message : "Falha ao consultar o Anzol.");
  process.exitCode = 1;
});
