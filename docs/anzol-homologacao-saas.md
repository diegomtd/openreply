# Anzol · homologação do piloto

## 1. Rodar a versão candidata na VPS

No checkout Git com acesso ao repositório, execute em um shell Linux. O comando só atualiza a referência de busca do Git e testa o conteúdo do commit em um diretório temporário. Ele não troca a branch do servidor nem publica a aplicação.

```sh
cd /opt/anzol/app &&
git fetch origin codex/anzol-saas-ativacao &&
git show FETCH_HEAD:scripts/test-vps.sh | sh -s -- FETCH_HEAD
```

Confirme que a pasta é um checkout do projeto, que o Docker está ativo, que há espaço e memória para a compilação e que o registro de pacotes está acessível. O teste usa contêineres temporários, PostgreSQL 17 e Redis separados, sem as chaves de produção. Registre o SHA exibido pelo script e confira se o processo termina com código zero. Em caso de erro, guarde a etapa e o primeiro erro sem credenciais.

## 2. Preparar a operação

- Identifique as imagens e os parâmetros em uso por web, worker e cron. Confira a versão real do banco e as migrações pendentes. Faça backup e teste a restauração fora do banco ativo. Não execute os scripts de mudança de provedor apenas para atualizar o aplicativo.
- Valide o domínio HTTPS escolhido para NEXTAUTH_URL sem redirecionar para outra marca, inclusive no retorno do OAuth. O cron usa essa origem e CRON_SECRET. Mantenha os segredos atuais de autenticação, criptografia, banco e Redis. O worker precisa da mesma ENCRYPTION_KEY da web.
- Defina ANZOL_PLATFORM_ADMIN_USER_IDS com os IDs internos das contas autorizadas. Confirme o e-mail e o ID do proprietário antes da inclusão. Valide um segundo usuário sem acesso ao painel. Nunca use o primeiro usuário encontrado como administrador por padrão.
- Configure RESEND_API_KEY e EMAIL_FROM com o remetente verificado. Envie um convite controlado para o operador, confira recebimento e domínio do link. O painel confirma a aceitação pelo provedor, a entrega precisa ser validada na caixa postal.
- Confira a habilitação de EASY_INSTAGRAM e a lista ANZOL_EASY_WORKSPACES. A API de agentes exige OPENREPLY_AGENT_WORKSPACE_ID com OPENREPLY_AGENT_TOKEN. A chave limitada usa OPENREPLY_AGENT_READ_TOKEN e OPENREPLY_AGENT_READ_WORKSPACE_ID. Use credenciais distintas.
- Use ANZOL_EASY_COST_BRL para o custo médio mensal por conexão e GIT_SHA para identificar a versão na rota /api/health. A estimativa padrão de R$ 30 é uma premissa comercial informada pelo proprietário. Confirme os canais ativos na fatura, inclusive os que tiverem ficado pendentes no provedor.

## 3. Publicar e verificar

1. Gere a imagem do SHA testado. Preserve a imagem anterior. Revise a lista completa de migrações desde a versão realmente instalada. A versão candidata inclui inscrições, planos, links de senha e fila de eventos.
2. Só avance após a homologação e o backup. Rode a migração de produção uma vez e atualize worker, web e cron com a mesma versão. Confira a política de migração na inicialização do Dockerfile existente. Não use a imagem padrão da web como comando do worker.
3. Confira /api/health com status 200, versão esperada e worker saudável. Confira o domínio final e os tempos do cron. Se falhar, restaure as imagens anteriores e preserve os dados. Não reverta o banco automaticamente.
4. Inscreva um perfil de teste, aprove em /admin e crie a senha em até 30 minutos. Teste reutilização e recuperação. Confira se a sessão anterior é recusada e se uma conta suspensa permanece sem acesso.
5. Conecte um Instagram de teste, envie uma mensagem consentida, confirme a origem no CRM e o registro único. Na Easy, a resposta manual é pelo Instagram. Revise erros do provedor no painel. Um evento não processado pode ser reenviado pelo operador depois de corrigir a causa. Os registros concluídos perdem o conteúdo criptografado e as falhas seguem a retenção de eventos do webhook.
6. Confira que o Essencial recusa um segundo perfil e o retorno automático. No Vendas, teste uma conversa elegível e uma expirada, que deve virar tarefa quando aplicável. Antes de reduzir um plano, pause os fluxos avançados já publicados diretamente na Easy. A troca local não despublica campanhas remotas.

## 4. Acompanhar o piloto

A página recebe interesse, sem cobrança. O operador aprova os acessos de Instagram. Operação continua em lista de espera até validar coexistência, elegibilidade do número e custos.

| Plano mensal | Preço | Conexões simuladas | Saldo após conexões |
| --- | ---: | ---: | ---: |
| Essencial | R$ 69 | 1 Instagram | R$ 39 |
| Vendas | R$ 99 | 1 Instagram | R$ 69 |
| Operação, proposta | R$ 249 | 1 Instagram e 1 WhatsApp | R$ 189 |

O saldo ainda deve pagar impostos, processamento de pagamentos, VPS, e-mail, suporte e eventuais tarifas da Meta. Telegram fica fora da conta. Não há cobrança automática de assinatura nesta etapa.

Acompanhe semanalmente os inscritos, aprovados, convites aceitos pelo provedor, senhas criadas, perfis conectados e contas com contatos. As contagens mostram o estado atual. Separe a lista de interesse ao medir conversão. Priorize o primeiro ponto de abandono. Se a senha foi criada sem conexão, confira elegibilidade e autorização. Se o perfil conectou sem contato, teste a palavra-chave e a chegada do evento. Se há conversas sem avanço, revise atribuição, tarefa e prazo de retorno no CRM.
