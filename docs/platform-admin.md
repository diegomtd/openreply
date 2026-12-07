# Operação do Anzol

## Administração

Configure **ANZOL_PLATFORM_ADMIN_USER_IDS** com os IDs internos dos operadores, separados por vírgula. Abra **Admin do Anzol** no menu do painel. Use contas individuais para identificar o operador na auditoria.

Aplique as migrações com o procedimento de homologação antes de iniciar a versão nova. O web e o worker usam o mesmo banco e o mesmo Redis de homologação. Homologue as permissões de cada operador antes de liberar o ambiente aos clientes.

| Papel no workspace | Operações |
| --- | --- |
| Proprietário | Time, conexões, regras, campanhas, atendimento e disparos |
| Administrador | Time, conexões, regras, campanhas, atendimento e disparos. A concessão do papel de administrador cabe ao proprietário |
| Editor de campanhas | Cria, edita, publica, pausa e remove campanhas |
| Atendente do Direct | Responde conversas, edita contatos e gerencia leads e retornos do CRM |
| Membro | Atendimento, contatos e CRM. Papel das equipes existentes |
| Leitor | Consulta campanhas, contatos e CRM |

O papel de administrador da plataforma é configurado por ID interno e dá acesso à visão do conjunto de workspaces. Suspender um usuário revoga suas sessões. Reativar o usuário libera um novo login. Convites e acesso direto são administrados em **Configurações → Time**.

## Ofertas no painel

Crie um rascunho e escolha o início e o fim no horário de Brasília. Preencha o ID para segmentar por workspace. Deixe vazio para todos.

**Publicar** habilita a exibição no período selecionado. **Pausar** tira a oferta do painel na próxima atualização. O painel aberto consulta campanhas ativas a cada minuto enquanto visível. Com períodos sobrepostos, a oferta do workspace tem prioridade sobre a oferta geral. Cada oferta registra até uma visualização e um clique por conta de usuário.

## Instagram

- Configure o menu por perfil em **Configurações → Boas-vindas e links do Direct**. Ele responde ao primeiro Direct de texto elegível. Campanhas que correspondem à mensagem têm prioridade.
- Para Live, habilite o campo **live_comments** no app Meta e confirme a assinatura do perfil. O teste é feito durante uma transmissão do perfil autorizado. O log registra recusas do provedor.
- Monte o teste A/B preenchendo **Variação B da abertura**. As letras seguem o contato para aquela campanha. Retome a tela de dados para conferir envios, leituras e toques da versão corrente.
- A origem de link ou anúncio aparece no CRM quando o webhook entrega uma referência. Verifique a entrega em um link do aplicativo e em um anúncio de clique para o Direct.

## MCP

A ferramenta **crm_resumo** retorna os dados do workspace configurado e oferece um cartão interativo nos clientes que carregam recursos MCP Apps. **ANZOL_MCP_ORIGIN**, configurada com a origem HTTPS do ambiente, fornece o botão para abrir o CRM.

A credencial de operação permite configurar as boas-vindas, editar funis de Live e consultar os resultados de A/B no workspace autorizado. **OPENREPLY_AGENT_CAN_ACTIVATE=1** habilita a ativação pelo MCP. Mantenha separadas a credencial de leitura e a de operação.
