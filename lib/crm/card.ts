export const crmCardResource = {
  uri: "ui://anzol/crm-v1.html",
  name: "Resumo do CRM do Direct",
  mimeType: "text/html;profile=mcp-app",
};

export const crmCardHtml = String.raw`<!doctype html>
<html lang="pt-br">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CRM do Direct</title>
<style>
  :root { color-scheme: light dark; font: 14px/1.45 system-ui, sans-serif; }
  body { margin: 0; }
  main { border: 1px solid color-mix(in srgb, currentColor 20%, transparent); border-radius: 14px; padding: 16px; }
  header, nav, li { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h1 { margin: 0; font-size: 19px; letter-spacing: -.03em; }
  nav { margin-top: 14px; justify-content: flex-start; flex-wrap: wrap; gap: 6px; }
  button { cursor: pointer; color: inherit; background: transparent; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); border-radius: 8px; padding: 6px 9px; font: inherit; }
  button[aria-pressed=true] { background: color-mix(in srgb, currentColor 12%, transparent); font-weight: 650; }
  ul { margin: 10px 0 0; padding: 0; list-style: none; }
  li { padding: 7px 0; overflow-wrap: anywhere; border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
  li:last-child { border-bottom: 0; }
  #empty { opacity: .75; margin-bottom: 0; }
</style>
</head>
<body>
<main>
  <header><h1>CRM do Direct</h1><button id="open" hidden>Abrir CRM</button></header>
  <nav aria-label="Seções do resumo">
    <button type="button" data-section="etapas" aria-pressed="true">Etapas</button>
    <button type="button" data-section="retornos" aria-pressed="false">Retornos</button>
    <button type="button" data-section="origensDirect" aria-pressed="false">Links e anúncios</button>
    <button type="button" data-section="publicacoes" aria-pressed="false">Publicações</button>
  </nav>
  <ul id="items" aria-label="Totais"></ul>
  <p id="empty" role="status">Carregando resumo.</p>
</main>
<script>
  const tabs = Array.from(document.querySelectorAll("[data-section]"));
  const list = document.getElementById("items");
  const empty = document.getElementById("empty");
  const open = document.getElementById("open");
  const labels = { NEW: "Novo", QUALIFIED: "Qualificado", PROPOSAL: "Proposta", WON: "Ganho", LOST: "Perdido", TASK: "Tarefa", SCHEDULED: "Agendado", SENDING: "Em envio", REVIEW: "Em revisão" };
  let section = "etapas";
  let data;
  let hostOrigin;
  let sequence = 1;

  function post(method, params, id) {
    window.parent.postMessage({ jsonrpc: "2.0", method, params, ...(id ? { id } : {}) }, hostOrigin || "*");
  }

  function paint() {
    list.replaceChildren();
    const rows = Array.isArray(data?.[section]) ? data[section] : [];
    for (const row of rows) {
      const name = row.etapa || row.status || row.idPublicacao || ((row.tipo === "anuncio" ? "Anúncio " : "Link ") + row.id);
      const count = row.leads ?? row.total;
      if (typeof name !== "string" || typeof count !== "number") continue;
      const item = document.createElement("li");
      const label = document.createElement("span");
      const total = document.createElement("strong");
      label.textContent = labels[name] || name;
      total.textContent = count.toLocaleString("pt-BR");
      item.append(label, total);
      list.append(item);
    }
    empty.hidden = list.children.length > 0;
    empty.textContent = data ? "Nenhum registro nesta seção." : "Carregando resumo.";
    open.hidden = typeof data?.urlCrm !== "string" || !data.urlCrm.startsWith("https://");
  }

  for (const button of tabs) {
    button.addEventListener("click", () => {
      section = button.dataset.section;
      for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab === button));
      paint();
    });
  }
  open.addEventListener("click", () => {
    if (!open.hidden) {
      if (hostOrigin) post("ui/open-link", { url: data.urlCrm }, ++sequence);
      else window.openai?.openExternal?.({ href: data.urlCrm });
    }
  });

  function show(result, metadata) {
    if (!result || !Array.isArray(result.etapas)) return;
    data = { ...result, urlCrm: metadata?.urlCrm };
    paint();
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (event.source !== window.parent || message?.jsonrpc !== "2.0") return;
    if (hostOrigin && hostOrigin !== "*" && hostOrigin !== event.origin) return;
    if (message.id === 1 && message.result && !hostOrigin) {
      hostOrigin = event.origin === "null" ? "*" : event.origin;
      post("ui/notifications/initialized", {});
      new ResizeObserver(() => {
        post("ui/notifications/size-changed", { height: Math.ceil(document.body.getBoundingClientRect().height) });
      }).observe(document.body);
    }
    if (message.method === "ui/notifications/tool-result") show(message.params?.structuredContent, message.params?._meta);
  });
  window.addEventListener("openai:set_globals", (event) => {
    show(event.detail?.globals?.toolOutput, event.detail?.globals?.toolResponseMetadata);
  });
  show(window.openai?.toolOutput, window.openai?.toolResponseMetadata);
  post("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "Anzol CRM", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: ["inline"] },
  }, 1);
</script>
</body>
</html>
`;
