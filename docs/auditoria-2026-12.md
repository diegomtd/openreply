# Auditoria do Anzol — dezembro de 2026

Data: 2026-12-09. Base analisada: `main` em `c9e8a74` (PR #24).
Comparação com o que está no ar em `automacao.conteudos.tech`.

Coordenação entre agentes: [`docs/agents/COORDENACAO.md`](agents/COORDENACAO.md).

---

## 1. Resumo em 30 segundos

| Área | Situação |
| --- | --- |
| Código na `main` | Saudável: 379 testes passando, typecheck limpo, lint 0 erros, build OK |
| Produção | **Desatualizada**: ≈ `e1719a7` (03/12), 35 commits atrás. Roda em containers Docker avulsos na Contabo, fora dos projetos do EasyPanel |
| Segurança | 5 vulnerabilidades críticas e 12 altas em dependências de produção |
| Bugs | Loop de redirecionamento com cookie inválido. Agent API sem escopo de workspace por padrão |
| MCP | Bem implementado, mas não está no ar, atende só 1 workspace por instalação e usa bearer fixo (não conecta direto no ChatGPT/claude.ai) |
| Landing nova | Muito melhor que a de produção. Faltam CTA de conversão acima da dobra, prova social e quebra de objeções |

---

## 2. É o mesmo código que o Codex está mexendo? E o deploy?

**Sim, a `main` contém todo o trabalho do Codex.** A branch mais recente dele
(`codex/anzol-piloto-homologacao`, 08/12) foi incorporada na `main` pelo
PR #24. Se o Codex tiver mudanças locais **não enviadas** (sem push), elas
não aparecem para ninguém. Peça a ele para sempre dar push na branch.

**Onde está instalado (corrigido em 09/12):** VPS Contabo `vmi3706303`
(IP `169.58.190.45`, 6 núcleos, 12 GB). O DNS de `automacao.conteudos.tech`
aponta para ela. O EasyPanel dessa VPS (`http://169.58.190.45:3000`) mostra a
lista de projetos **vazia**, e isso bate com os scripts de migração do PR #8:
o Anzol **não é um projeto do EasyPanel**. Ele roda como containers Docker
avulsos criados por `scripts/migracao/instalar-anzol.sh`. O EasyPanel só
empresta o roteador HTTPS (Traefik), por meio de um arquivo de rota.

| Peça | Como roda (segundo o script) |
| --- | --- |
| Código | `git clone` da `main` em `/opt/anzol/app` |
| Variáveis | `/opt/anzol/anzol.env` (permissão 600). É aqui que entram as env vars novas |
| web | container `anzol-web`, imagem `anzol/web` (`Dockerfile`). Roda `npm run db:migrate && npm start`, ou seja, as migrações aplicam sozinhas |
| worker | container `anzol-worker` (`Dockerfile.worker`) |
| cron | container `anzol-cron` (`Dockerfile.cron`) |
| Banco | container `anzol-postgres` (postgres:17), volume `anzol_pg` |
| Fila | container `anzol-redis` (redis:7), volume `anzol_redis` |
| HTTPS | `/etc/easypanel/traefik/config/anzol.yaml` → `anzol-web:3000` |

Existe um caminho alternativo (`restaurar-contabo.py`) que usa o nome
`openreply-web`. O primeiro passo do deploy confirma qual dos dois está no ar.

### Passo a passo do deploy (SSH como root na VPS)

Não há botão "Deploy" no EasyPanel para o Anzol. O deploy é por terminal.
O acesso é por SSH ou pelo console VNC da Contabo, que pede para definir
uma nova senha.

1. **Ver o que está rodando:**
   `docker ps --format '{{.Names}} | {{.Image}} | {{.Status}}'` e
   `git -C /opt/anzol/app log -1 --oneline`. Esperado hoje: `e1719a7` ou
   próximo. Se os nomes forem `openreply-*`, adapte os comandos abaixo.
2. **Backup do Postgres** (não há snapshot nem backup automático contratado
   na Contabo):
   `docker exec anzol-postgres pg_dump -U postgres -Fc openreply > /root/anzol-$(date +%F).dump`
   e copie o arquivo para fora da VPS. São 11 migrações novas, todas
   aditivas. O Postgres 17 atende o `ALTER TYPE ... ADD VALUE`.
3. **Variáveis novas** em `/opt/anzol/anzol.env` (`nano`, nunca no
   repositório):

   | Variável | Para quê | Obrigatória? |
   | --- | --- | --- |
   | `ANZOL_PLATFORM_ADMIN_USER_IDS` | IDs de usuário com acesso ao admin da plataforma | Sim, para usar o admin |
   | `ANZOL_MCP_TOKEN` | Chave de leitura do MCP (mín. 32 caracteres aleatórios) | Só se for usar MCP |
   | `ANZOL_MCP_CONTROL_TOKEN` | Chave de operação do MCP (campanhas, Direct) | Opcional |
   | `ANZOL_MCP_WORKSPACE_ID` | Workspace que o MCP enxerga | Com MCP |
   | `ANZOL_MCP_ORIGIN` | `https://anzol.oceanoazul.tech` (ver 2.1) | Com MCP |
   | `OPENREPLY_AGENT_WORKSPACE_ID` | Prende a Agent API a um workspace | **Sim**: o script reaproveita o `OPENREPLY_AGENT_TOKEN` da Firma/Netuno (ver B2) |
   | `OPENREPLY_AGENT_CAN_ACTIVATE` / `OPENREPLY_AGENT_CAN_PUBLISH` | Libera ativar campanha/publicar via agente | Deixe desligado no começo |
   | `ANZOL_EASY_API_KEY` / `ANZOL_EASY_WORKSPACES` | Integração EasyCoexistence | Só se for usar a Easy |

   Gere chaves com `openssl rand -base64 48`.
4. **Atualizar e subir:** `bash instalar-anzol.sh` (o script do PR #8, que
   deve estar na VPS; se não estiver, copie de `scripts/migracao/`). Ele faz
   `git pull` da `main`, reconstrói as três imagens e recria web, worker e
   cron com o `anzol.env`. Banco, Redis e chaves são mantidos.
   Equivalente manual: `git -C /opt/anzol/app pull --ff-only`, depois
   `docker build` das três imagens e `docker rm -f` + `docker run` dos três
   containers, com os mesmos parâmetros do script.
   **Reiniciar o container não puxa código novo.** Foi por isso que o erro
   "Unsupported request – method type: get" continuou aparecendo.
5. Verifique:
   - `https://automacao.conteudos.tech/` mostra "Quantas vendas ficaram sem
     resposta no seu Direct?" (e não "Make every comment start the right DM").
   - `/api/health` responde OK.
   - `docker logs anzol-web` mostra as 11 migrações aplicadas.
   - Conectar uma conta nova do Instagram completa sem erro.
6. **Deploy sem SSH (próximo passo):** um GitHub Action que, a cada merge na
   `main`, entra por SSH com uma chave dedicada (secret do GitHub) e roda o
   script. Ou então migrar o Anzol para um projeto de verdade no EasyPanel,
   com deploy automático pelo GitHub. Assim produção nunca mais fica 35
   commits atrás, e nenhum agente precisa de senha.

As correções dos antigos PRs #25 e #26 já estão na `main` (ver B3). Não há
pré-requisito de merge para esse deploy.

### 2.1 Mudança de domínio para `anzol.oceanoazul.tech`

Hoje (09/12) `anzol.oceanoazul.tech` está no Cloudflare e responde
**307 → `https://automacao.conteudos.tech`**. Quem gera esse redirecionamento
é uma regra do próprio Cloudflare: a página do 307 é do Cloudflare, e a
requisição nem chega à VPS. O domínio antigo aponta direto para a VPS
(`169.58.190.45`, sem Cloudflare).

O app monta todas as URLs públicas a partir de `NEXTAUTH_URL`:

- retorno do login do Instagram (`/api/instagram/callback`);
- links rastreados `/r/...` enviados nas DMs;
- convites, relatórios compartilhados e callback da Easy.

Ordem segura. Os passos na VPS estão automatizados em `scripts/dominio-anzol.sh`
(`rota`, `trocar`, `conferir`). Ele não altera a rota atual e faz backup antes de trocar.


1. **Cloudflare (zona oceanoazul.tech):** apagar a regra de redirecionamento
   `anzol → automacao`. Criar um registro `A anzol → 169.58.190.45`, com
   proxy e SSL iguais aos de `firma.oceanoazul.tech`, que já roda nessa
   mesma VPS e Traefik. Se o certificado da origem ainda não existir, use
   SSL "Full" (não "strict") até o Traefik emitir o dele.
2. **Traefik na VPS:** em `/etc/easypanel/traefik/config/anzol.yaml`, a
   regra de host precisa aceitar os **dois** domínios, por exemplo
   ``Host(`anzol.oceanoazul.tech`) || Host(`automacao.conteudos.tech`)``.
   Copie o formato de `firma.yaml`.
3. **Meta (app ConteudOS → Instagram → login comercial):** adicionar a URI de
   redirecionamento `https://anzol.oceanoazul.tech/api/instagram/callback`
   **mantendo a antiga**. Atualizar também a URL de callback do webhook
   (`https://anzol.oceanoazul.tech/api/webhook`), os domínios do app e as
   URLs de privacidade (`/privacy`), termos (`/terms`) e exclusão de dados
   (`/data-deletion`). Se o App Review estiver em andamento, confira se a
   troca não reinicia a análise.
4. **`/opt/anzol/anzol.env`:** `NEXTAUTH_URL=https://anzol.oceanoazul.tech`
   e `ANZOL_MCP_ORIGIN=https://anzol.oceanoazul.tech`. Recriar web, worker e
   cron (no deploy da seção 2). Faça o merge do PR #30 antes, para o cron
   seguir o `NEXTAUTH_URL`.
5. **Easy (se usada):** reconfigurar os canais, porque o callback
   `/api/webhook/easycoexistence/<canal>` foi registrado com o domínio antigo.
6. **Testar no domínio novo:** login por e-mail, conectar o Instagram, um
   comentário de teste gerando DM, um link `/r/...` e `/api/health`.
7. **Só depois:** inverter o redirecionamento. O domínio antigo passa a
   mandar para o novo (301, preservando caminho e parâmetros). **Nunca
   desligue o domínio antigo:** links `/r/...` já enviados em DMs e os
   tokens de webhook antigos continuam apontando para ele.

As sessões são por domínio: todos precisarão entrar de novo no endereço novo.
Os tokens do Instagram já salvos continuam válidos: eles não dependem do
domínio.

---

## 3. Erros e riscos encontrados

### B1 — Loop de redirecionamento (ERR_TOO_MANY_REDIRECTS)

`proxy.ts` considera o usuário logado só porque **existe** um cookie de
sessão, e manda `/login` para `/dashboard`. O layout do dashboard chama
`auth()` e, se a sessão for inválida (cookie velho, `AUTH_SECRET` trocado,
usuário apagado), manda de volta para `/login`. O resultado é um loop infinito.

Correção: tirar o redirecionamento `/login → /dashboard` do `proxy.ts`.
A página `/login` passa a chamar `await auth()` e só redireciona se a sessão
for válida. Opcionalmente, ela apaga o cookie inválido.

### B2 — Agent API sem escopo de workspace por padrão

`lib/agent/router.ts`: sem `OPENREPLY_AGENT_WORKSPACE_ID`, o token único
`OPENREPLY_AGENT_TOKEN` não filtra workspace, e um vazamento dá acesso a
todos os clientes. Mitigação imediata: definir a variável em produção.
Correção definitiva: chaves por workspace (o PR #22 já começou isso).

### B3 — PRs #25 e #26 já incorporados (corrigido em 09/12)

O Codex conferiu e eu confirmei: as duas proteções já estão na `main`.
`app/api/instagram/disconnect/route.ts` exige `instagramAccountId`, e
`lib/funnels/sequence.ts` só continua com interação registrada dentro da janela de 24h.
Os conflitos dos PRs antigos vêm da evolução posterior do código. Os testes
extras do Codex (`codex/instagram-followup-window`) passaram: typecheck,
lint 0 erros, 382 testes. Os PRs #25 e #26 podem ser fechados sem merge,
por decisão do Diego.

### B4 — Dependências vulneráveis (`npm audit --omit=dev`)

21 vulnerabilidades: 5 críticas e 12 altas.

| Pacote | Atual | Alvo | Nota |
| --- | --- | --- | --- |
| `next` | 16.2.6 | 16.5.x | Bypass de Proxy com Turbopack. Impacto baixo aqui, porque as APIs validam sessão |
| `next-auth` / `@auth/core` | 5.0.0-beta.31 | beta.32 | Bypass por homóglifo no e-mail, falha aberta em erro de config |
| `@auth/prisma-adapter` | — | 2.11.3 | |
| `zod` | — | ≥ 4.6.6 | |
| `prisma` / `@prisma/client` | 7.8 | 7.10.x | Atualizar os dois juntos |

Rodar a suíte completa e um login de ponta a ponta depois de atualizar.

### B5 — Pequenos

- `cron-entrypoint.sh` tem o domínio fixo. Usar `${NEXTAUTH_URL}`.
- Não há `.dockerignore`: o build copia `node_modules`, `.git` e `.env*` locais
  para a imagem. Criar um `.dockerignore`.
- `/api/health` não informa a versão. Passar `GIT_SHA` como build arg e
  devolver no health. É assim que se descobre, em 2 segundos, se o deploy
  pegou.
- 5 avisos de lint (variáveis não usadas em testes).
- Conectar uma segunda conta do Instagram: a Meta reaproveita a sessão do
  instagram.com aberta no navegador e não tem parâmetro para forçar login.
  Colocar uma dica na tela: "Para conectar outro perfil, saia do
  instagram.com neste navegador antes de clicar".
- App Review da Meta pendente: hoje só contas testadoras conseguem conectar.

---

## 4. Gaps de produto (o que falta para escalar como SaaS)

1. **Cobrança.** Existe `lib/billing`, mas a landing manda para "Acessar o
   Anzol" sem checkout. Para o piloto, um link de pagamento recorrente já
   resolve (Stripe, Mercado Pago ou Cakto).
2. **Onboarding guiado.** Do cadastro até a primeira DM automática em menos
   de 5 minutos: conectar conta → escolher Reel → palavra → mensagem → testar.
3. **MCP e Agent API por workspace.** Hoje é 1 workspace fixo por instalação
   (detalhes na seção 5).
4. **Observabilidade.** Versão no health, alerta quando o worker para,
   painel de falhas de envio por conta.
5. **Branches antigas.** Há mais de 10 `claude/project-thread-*` paradas.
   Limpar as já incorporadas, com aprovação do Diego.

---

## 5. MCP: como está, o que corrigir e como usar

### Como está

`/api/mcp` (Streamable HTTP, stateless) implementa o protocolo 2026-07-28 e
os legados 2025-11-25, 2025-06-18 e 2025-03-26. Ele tem:

- token comparado em tempo constante;
- checagem de `Origin`;
- workspace fixado no servidor (o cliente não escolhe);
- `crm_resumo` com cartão visual (`_meta.ui.resourceUri`, padrão MCP Apps);
- ferramentas de operação liberadas por uma segunda chave
  (`ANZOL_MCP_CONTROL_TOKEN`);
- ativação e publicação travadas por `OPENREPLY_AGENT_CAN_*`.

Está bem feito. Os problemas são de alcance, não de qualidade.

### O que corrigir

1. **Não está no ar.** Depende do deploy (seção 2).
2. **Um workspace por instalação.** Para vender como SaaS, cada cliente
   precisa da própria chave. Criar uma tabela de chaves por workspace (hash +
   escopos `read` / `operate` / `publish` + último uso + revogação),
   reaproveitando a ideia do PR #22.
3. **ChatGPT (web/app) e claude.ai não aceitam bearer fixo** em conectores
   personalizados: eles pedem OAuth (ou nenhum auth). Para o cliente final
   conectar o Anzol no ChatGPT/Claude com um clique, é preciso implementar
   OAuth 2.1 com descoberta (`/.well-known/oauth-protected-resource` e
   servidor de autorização com PKCE). O usuário escolhe o workspace na tela
   de consentimento.
4. **Auditoria por chamada.** Gravar quem chamou qual ferramenta, com quais
   argumentos e qual resultado, e mostrar no painel. É pré-requisito para
   liberar `CAN_PUBLISH` com segurança.
5. **Rate limit por chave**, para um agente em loop não derrubar a VPS
   (que tem 1 core).

### Como usar hoje (bearer, para você e para os agentes de código)

Use a chave de leitura no dia a dia. Use a de operação só quando for mandar o
agente mexer em campanhas. Nunca coloque chaves em arquivos versionados.

**Claude Code**

```sh
export ANZOL_MCP_TOKEN="..."   # no seu shell, nunca no repositório
claude mcp add --transport http anzol https://automacao.conteudos.tech/api/mcp \
  --header "Authorization: Bearer $ANZOL_MCP_TOKEN"
```

Ou, por projeto, em `.mcp.json` (o Claude Code expande variáveis de ambiente):

```json
{
  "mcpServers": {
    "anzol": {
      "type": "http",
      "url": "https://automacao.conteudos.tech/api/mcp",
      "headers": { "Authorization": "Bearer ${ANZOL_MCP_TOKEN}" }
    }
  }
}
```

**Codex CLI** (`~/.codex/config.toml`):

```toml
[mcp_servers.anzol]
url = "https://automacao.conteudos.tech/api/mcp"
bearer_token_env_var = "ANZOL_MCP_TOKEN"
```

Teste com `ANZOL_MCP_URL=https://automacao.conteudos.tech/api/mcp node scripts/check-crm-mcp.mjs`.

**ChatGPT web / claude.ai:** só depois do OAuth (item 3 acima).

### Prompts que valem a pena

- "Resuma o CRM desta semana: quantos leads por etapa, quais retornos estão
  atrasados e qual post trouxe mais conversas."
- "Para o Reel de ontem, crie uma campanha em rascunho com a palavra CATÁLOGO,
  abertura curta e um lembrete em 2 horas para quem não clicou. Não ative."
- "Compare as variações de mensagem de abertura e me diga qual venceu e por quê."

---

## 6. Para onde a IA está indo, e como o Anzol se destaca

A tendência de 2026 é **software que o agente do cliente opera**: o lojista
não abre o painel, ele pede ao ChatGPT ou ao Claude, e o agente usa o MCP.
O Anzol já tem metade disso pronta (MCP + Agent API + cartão visual). As
apostas, em ordem de impacto:

1. **"Anzol dentro do ChatGPT/Claude"** (OAuth + listagem nos diretórios de
   apps/conectores). É canal de distribuição, não só integração.
2. **Copiloto do Direct.** Classificar a intenção de cada mensagem (preço,
   catálogo, dúvida, reclamação), sugerir resposta no tom da marca, mover o
   card no Kanban sozinho e resumir a conversa quando passar para um humano.
3. **Campanha por linguagem natural.** "Quero vender o kit de Natal neste
   Reel" → o Anzol monta palavra, abertura, sequência e lembretes como
   rascunho. O humano só aprova.
4. **Experimentos com vencedor automático.** Os A/B de abertura já existem.
   Falta promover o vencedor sozinho (bandit), com relatório.
5. **Áudio do Direct.** Transcrever áudio recebido e tratar como texto no CRM.
6. **Relatório "receita atribuída por post"** (`WON` + origem já existem).
   Esse é o número que faz o lojista renovar.

Regra de ouro: toda ação de IA que envia algo para cliente final começa como
**rascunho** ou exige aprovação, e respeita a janela de 24h. Isso é
diferencial de confiança e evita bloqueio pela Meta.

---

## 7. Página de vendas: avaliação e copy

### Produção hoje × landing nova (já na `main`)

| | Produção (no ar) | Nova (`main`) |
| --- | --- | --- |
| Idioma/público | Inglês, devs ("Open-sourced ManyChat", GitHub 3.7K) | PT-BR, dono de loja que vende pelo Direct |
| Promessa | Automação de comentário → DM | Vendas que se perdiam no Direct viram oportunidade |
| Visual | Template SaaS genérico (laranja + dashboard escuro) | Identidade própria: pescaria, boia, entardecer, verde-musgo + creme |
| Demonstração | Print estático | História em scroll (Marina) + simulador interativo |
| Preço | Não tem | R$ 99/mês por perfil |

A nova é muito superior. Pontos a ajustar:

1. **Não tem CTA de conversão acima da dobra.** Os dois botões do hero
   ("Veja uma venda acontecer" e "Ir para o simulador") só rolam a página.
   No topo há apenas "Entrar". Colocar um CTA principal
   "**Testar no meu perfil**" (cadastro) e deixar o scroll como secundário.
2. **Zero prova social.** Nenhum número, depoimento ou print real. Use seus
   próprios perfis como primeiro case (conversas abertas, tempo de resposta,
   vendas) e mostre prints reais do Kanban.
3. **"Preço proposto para o piloto"** soa provisório. Troque por uma oferta
   fechada (abaixo).
4. **Objeções principais não respondidas.** O FAQ tem 3 perguntas e não
   fala do medo nº 1 do público brasileiro: "minha conta vai ser bloqueada?".
5. **Jargão no subtítulo.** "Oportunidade com origem, responsável e hora de
   voltar" é linguagem de CRM, não de lojista.
6. **Mobile:** sobra uma faixa escura vazia abaixo do hero, antes da história.
   No desktop, o H1 quebra em 4 linhas. Aumentar a largura máxima para 3.
7. **Rodapé com link do GitHub.** Para quem compra, isso não ajuda.
   Decidam: produto SaaS (tirar) ou open source (explicar o benefício).
8. **Sem rastreamento de conversão** (pixel/eventos) no CTA. Sem isso, não dá
   para medir tráfego pago.

### Copy sugerida

**Hero**

> CRM PARA VENDER PELO INSTAGRAM
>
> # Quantas vendas ficaram sem resposta no seu Direct?
>
> Alguém comenta "quero" no seu Reel e você vê só no dia seguinte. O Anzol
> responde em segundos, leva a conversa para o Direct e organiza cada
> interessado num quadro de vendas, com lembrete de quando voltar.
>
> **[Testar no meu perfil]**  ·  Ver uma venda acontecer (30 s)
>
> API oficial da Meta · sem senha do Instagram · cancele quando quiser

Alternativas de título para teste A/B:

- "Seu Reel viraliza. Seu Direct não dá conta."
- "Cada comentário é alguém levantando a mão. Não deixe passar."
- "Pare de responder 'manda o link' um por um."

**Oferta**

> **Piloto fundador · R$ 99/mês por perfil**
> Preço travado enquanto você for cliente. Vagas limitadas para acompanharmos
> cada piloto de perto.
>
> ✓ Resposta automática a comentários e no Direct
> ✓ Quadro de vendas com a origem de cada lead
> ✓ Lembretes e retornos dentro da regra de 24h da Meta
> ✓ Teste A/B da mensagem de abertura
>
> **[Quero uma vaga no piloto]**

(Garantia e número de vagas são decisão comercial do Diego. Se houver
garantia, coloque logo abaixo do botão.)

**FAQ: perguntas a acrescentar**

- *Minha conta pode ser bloqueada?* Não usamos robô nem senha: o Anzol usa a
  API oficial da Meta, a mesma das grandes ferramentas, e respeita a janela
  de 24h.
- *Preciso de conta profissional?* Sim, uma conta comercial ou de criador.
- *E se a pessoa responder dias depois?* A conversa volta para o quadro e
  vira tarefa para sua equipe.
- *Funciona com equipe?* Sim, com papéis de editor, atendimento e leitura.
- *Tem fidelidade?* Não. Cancele quando quiser.
- *Qual a diferença para o ManyChat?* O Anzol é focado em vender pelo
  Direct: quadro de vendas, origem por post e retorno no tempo certo, em
  português e com preço em real.

---

## 8. Viral no próprio uso (product-led growth)

O produto vive de "comente X e receba no Direct". **Use o próprio produto
como a campanha de marketing.**

1. **A demo é o anúncio.** Todo Reel do Anzol termina com "comenta ANZOL".
   Quem comenta recebe, em segundos, uma DM do Anzol: essa é a demonstração.
   A pessoa vive o produto antes de entrar no site.
2. **Raio-X do Direct (isca gratuita).** A pessoa conecta o Instagram e
   recebe: "nos últimos 30 dias, 47 comentários pediram preço/link e 19 não
   tiveram resposta". O resultado sai como imagem pronta para Stories
   ("Eu deixei 19 vendas no vácuo 😬"), com o @ do Anzol.
3. **Wrapped semanal.** Toda segunda, um cartão 1080×1920 com "conversas
   abertas, leads recuperados, post campeão", para compartilhar com um toque.
   O cliente posta seus resultados e marca o Anzol.
4. **Galeria pública de funis.** O cliente publica o funil que funcionou
   (sem dados pessoais) numa página com SEO (`lib/seo-pages.ts` já existe)
   e um botão "usar este funil no meu Anzol".
5. **Indicação:** 1 mês grátis para quem indica e para o indicado. Mostrar
   no painel depois da primeira venda marcada como `WON` (momento de euforia).
6. **Selo no link de rastreamento** (`/r/[slug]`) para planos gratuitos:
   "enviado com Anzol". **Nunca** colocar selo dentro da DM do cliente final.

---

## 9. Conteúdos virais para divulgar o Anzol

Todos terminam com a palavra-chave no comentário, para o próprio Anzol responder.

| # | Formato | Gancho (primeiros 2 s) | Desenvolvimento | CTA |
| --- | --- | --- | --- | --- |
| 1 | Reel | "Esse vídeo é a demonstração. Comenta ANZOL e olha seu Direct." | Tela gravada: comentário → DM chegando em 3 s → card no Kanban | Comenta ANZOL |
| 2 | Reel bastidor | "Coloquei duas IAs pra construir meu SaaS e criei um arquivo pra elas conversarem." | Mostrar este arquivo de coordenação, uma pegando tarefa da outra | Comenta AGENTES |
| 3 | Reel POV | "POV: você postou o Reel, foi dormir e acordou com 47 conversas organizadas." | Celular de manhã, quadro cheio, café | Comenta QUADRO |
| 4 | Carrossel | "Seu 'manda o link' está custando vendas" | Custo de responder tarde, com dados do Raio-X | Comenta RAIOX |
| 5 | Carrossel | "7 palavras para pedir no comentário que vendem mais que LINK" | Dados dos testes A/B de abertura | Comenta PALAVRAS |
| 6 | Reel tutorial | "Do Reel à venda em 4 cliques" | Criar campanha ao vivo, em tempo real | Comenta TUTORIAL |
| 7 | Reel com IA | "Pedi pro ChatGPT gerenciar meu Direct" | Agente usando o MCP: "resume minha semana" → cartão do CRM | Comenta MCP |

O formato 2 conversa com o seu público de IA e mostra o produto sendo
construído em público. O formato 1 tem o loop viral mais curto.

---

## 10. Ordem recomendada

1. Fechar #25 e #26 (já incorporados) e, se quiser, mesclar os testes extras do Codex.
2. Correção de B1 e atualização de dependências (B4).
3. SSH → backup → env vars em `anzol.env` → `instalar-anzol.sh` → verificação.
4. Ajustes da landing (CTA, prova social, FAQ, oferta) + pixel.
5. Reel nº 1 ("a demo é o anúncio") rodando no perfil.
6. Raio-X do Direct e Wrapped semanal.
7. MCP por workspace + OAuth → Anzol dentro do ChatGPT/Claude.
