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

A entrega real usa o conector direto da Meta já usado pela caixa de entrada.
Para a Easy Coexistence, confirme um endpoint independente de gatilho, autenticação
por cliente, ID de aceite e regras de janela com um Instagram de teste. A Partner
API consultada descreve respostas reativas. O CRM pode manter tarefas humanas
enquanto a capacidade de envio agendado do fornecedor é validada.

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
