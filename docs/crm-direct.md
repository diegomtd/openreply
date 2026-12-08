# CRM do Direct

## O produto e a oferta

O Anzol atende o negócio que já recebe pedidos pelo Instagram. Uma campanha
abre a conversa. O contato chega ao CRM após uma interação ou quando alguém da
equipe o adiciona. O vendedor atribui responsável, muda a etapa e marca a próxima
ação. A caixa de entrada existente continua sendo o ponto para responder e
conferir o resultado de uma mensagem.

A primeira oferta comercial é um piloto de R$ 99/mês para um perfil
profissional. A meta é fazer a equipe perder menos conversas de compra e entender
quais posts trazem leads para o funil. O caso inicial deve ser uma operação que
já venda catálogo ou serviços pelo Direct.

| Premissa por perfil no piloto | Valor |
| --- | ---: |
| Receita | R$ 99,00 |
| Provedor de conexão, quando usado | R$ 30,00 |
| Infraestrutura, atendimento e processamento | R$ 25,00 |
| Reserva simulada para taxas e tributos | R$ 9,90 |
| Contribuição estimada antes de CAC e estrutura fixa | R$ 34,10 |

O preço é uma hipótese de piloto. Compare o custo e a retenção de quem faz a
primeira campanha com quem cria uma segunda. Acompanhe respostas em DM, leads
qualificados por publicação, tempo até o atendimento e negociações marcadas
como ganhas. Ganho no CRM é uma etapa informada pela equipe. Pagamento
confirmado exige uma integração com o sistema de vendas.

## A operação no painel

1. Use a automação existente para receber pedidos e respostas de uma publicação.
2. Em CRM do Direct, mova o lead entre Novo, Em conversa, Qualificado, Proposta,
   Ganho e Perdido. O filtro por perfil e o responsável ajudam a organizar o quadro.
3. Abra o Direct para consultar o histórico. Agende uma tarefa ou redija e agende
   uma mensagem automática pelo cartão. Uma resposta humana na caixa de entrada
   pausa o retorno automático pendente.
4. Consulte o status no cartão. Um retorno convertido em tarefa pede ação humana.
   Uma entrega incerta pede conferência no Direct antes de qualquer novo envio.

A primeira automação que realmente enviou o comentário para DM registra a
origem. Contatos antigos podem mostrar a campanha, sem o ID exato do post.
Novos IDs de origem só são gravados depois da aceitação de um envio associado a
uma publicação. Posições do funil e atribuição pertencem ao workspace.

O worker existente consulta os retornos agendados a cada 30 segundos. Um
registro do Postgres com reivindicação condicional evita que dois processos
entrem no mesmo envio. O worker consulta o estado do lead antes de enviar.
A janela conserva o horário original do webhook do Instagram. Apoio humano,
nova interação, pausa e opt-out invalidam um retorno automático conforme o
estado conferido. Quando o Instagram recusa o retorno, a equipe recebe uma
tarefa. Uma falha ambígua fica para conferência. Um intervalo permanece entre
a verificação local e a chamada à Meta. A política de entrega da Meta vale
na rede.

A entrega implementada usa o conector direto da Meta. O follow-up da campanha
é enfileirado após o aceite do bônus e usa a data da interação do seguidor no
webhook. Comentário, recibo de leitura e clique em URL não abrem a janela.
Use passos condicionais de clique quando a mensagem precisar perguntar
se a pessoa conseguiu acessar o material.

### Compatibilidade com a EasyCoexistence

| Função do Instagram | Cobertura documentada pela EasyCoexistence |
| --- | --- |
| Conexão, comentário, palavra-chave e post específico | Partner API, eventos de comentário e automações com filtro por publicação. |
| Direct, resposta pública, primeira resposta privada e Stories | Mensagens, respostas a comentários e encaminhamento de eventos de Stories. Confirmar com um perfil do piloto os gatilhos de resposta e menção em Story. |
| Esperar e retomar dentro da janela | A Easy documenta espera em um fluxo e envio pelo próprio MCP. O [guia da Partner API](https://easycoexistence.com/pt/docs/platforms/instagram-inbox-api) informa que o REST de Instagram responde pela automação e pelo callback. Um envio avulso programado no worker do Anzol precisaria de uma operação disponibilizada para parceiros. |
| Botão inicial e botão de confirmação | Encaminha toques de respostas rápidas. Os botões de postback usados pelo Anzol exigem adaptação. |
| Confirmar que a pessoa segue antes de liberar o bônus | A Meta documenta `is_user_follow_business` após consentimento. A exposição desse campo pela Partner API precisa de confirmação do fornecedor. |
| Links rastreados, ramificação por clique, CRM e tarefas | As regras e o histórico rodam no Anzol. O transporte dos links e os eventos da conexão precisam passar no teste de ponta a ponta. |
| Histórico de Direct e confirmação de leitura | A Easy encaminha eventos em tempo real e declara que o repasse não guarda cópia para reenviar. Validar importação de conversas anteriores e recibos de leitura antes de contar com eles. |
| Publicações e métricas | O MCP da Easy documenta publicação, leitura de posts e insights. |

[Partner API para DMs](https://easycoexistence.com/pt/docs/platforms/instagram-dm-api) ·
[Eventos de botão](https://easycoexistence.com/pt/docs/instagram/webhook-messaging-postbacks) ·
[MCP da Easy](https://easycoexistence.com/pt/docs/mcp) ·
[Consulta de perfil da Meta](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/user-profile)

## MCP para Codex

O endpoint HTTPS /api/mcp lê totais do CRM, dos retornos e das publicações de
origem. A ferramenta crm_resumo recebe argumentos vazios. Ela usa o workspace
configurado no servidor e não recebe IDs de workspace da chamada. O escopo do
piloto é leitura agregada. O agente pode analisar, resumir e propor próximos
passos. O operador agenda no painel e é o worker do Anzol que pode enviar.

No ambiente de homologação, aplique as migrações em Postgres e atualize o web
e o worker juntos. Ative o MCP só nesse ambiente com:

- ANZOL_MCP_WORKSPACE_ID do workspace de homologação.
- ANZOL_MCP_TOKEN com uma chave dedicada aleatória de, no mínimo, 32 caracteres.
- ANZOL_MCP_ORIGIN com a origem HTTPS esperada para clientes que informam Origin.

No host que executa Codex CLI, a configuração para o teste remoto é:

```toml
[mcp_servers.anzol_crm]
url = "https://staging.example.com/api/mcp"
bearer_token_env_var = "ANZOL_MCP_TOKEN"
```

No Codex Cloud, use o ambiente em que a tarefa roda e libere o domínio de
homologação. Para testar o caminho HTTP do container, injete uma chave de
homologação de curta duração aprovada e configure ANZOL_MCP_URL com o endpoint.
Rode:

```sh
node scripts/check-crm-mcp.mjs
```

O script inicializa o protocolo, lista as ferramentas e chama crm_resumo.
Um teste nesse ambiente valida a rede e a chave. A descoberta pelo host de
Codex ou por um plugin do ChatGPT também precisa ser testada na instalação em
que será usada. No ambiente legado de Codex Cloud, Secrets só estão disponíveis
na fase de setup. Use a configuração do seu ambiente para credenciais válidas
na fase apropriada. O bearer de homologação não é OAuth de integração pública.

### Comandos do Instagram

A credencial `ANZOL_MCP_TOKEN` acessa `crm_resumo`. Configure uma chave de
operação dedicada em `ANZOL_MCP_CONTROL_TOKEN` para gerenciar campanhas,
consultar posts, comentários, Direct, métricas e logs, operar leads e
agendar retornos. Os comandos usam o `ANZOL_MCP_WORKSPACE_ID` fixado
no servidor. A criação de campanha gera um rascunho desligado. A ativação e
a publicação respeitam `OPENREPLY_AGENT_CAN_ACTIVATE` e
`OPENREPLY_AGENT_CAN_PUBLISH`, respectivamente.

`instagram_campanha_editar_funil` muda a abertura, a exigência de seguir
e os passos, com tempo e condição por passo. A sequência pode continuar após
o clique, lembrar quem deixou o link sem abrir ou perguntar se o bônus funcionou.
Use `instagram_consultar` com recurso `automations` e o ID da campanha para
revisar a configuração.

## Aceite do piloto

- Publicar a página de venda na mesma versão em que o painel CRM estiver disponível
  para o piloto. A simulação da página usa dados fictícios.
- Com dois perfis de teste legitimamente autorizados, reproduzir comentário,
  resposta, origem, mudança de etapa e tarefa. Confirmar ausência de acesso cruzado.
- Testar um retorno automático dentro da janela e repetir fora dela. Responder
  depois de agendar e verificar o cancelamento do envio pendente.
- Conferir na caixa de entrada um envio de teste e o respectivo ID gravado pela Meta.
- Executar o teste MCP a partir do ambiente de Codex desejado e verificar que
  ele devolve apenas o resumo do workspace autorizado.
- Rodar o piloto de preço com um perfil por cliente e medir volume, suporte e
  retenção antes de ampliar para equipe, perfis extras ou cobrança recorrente.

[Meta · Respostas privadas](https://developers.facebook.com/documentation/instagram-platform/private-replies) · [Easy · API de DM](https://easycoexistence.com/docs/platforms/instagram-dm-api) · [OpenAI · MCP no Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [OpenAI · Codex Cloud](https://learn.chatgpt.com/docs/cloud) · [Protocolo MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
