# Instagram via EasyCoexistence

O Anzol abre um link da Partner API em **Configurações → Instagram via EasyCoexistence**. O administrador faz a conexão da conta profissional no site da EasyCoexistence e volta para o Anzol. O serviço encaminha os novos eventos; o histórico armazenado no Instagram antes da conexão continua no Instagram.

## Configuração

- Defina ANZOL_EASY_API_KEY no servidor, com uma chave da conta EasyCoexistence, e NEXTAUTH_URL com a origem HTTPS do Anzol.
- Use ANZOL_EASY_WORKSPACES para liberar a integração a workspaces específicos do piloto.
- Use um perfil de homologação e confirme o estado do webhook em Configurações. A assinatura do canal permanece cifrada no servidor.
- Nas contas ligadas pela EasyCoexistence, a caixa de entrada do Anzol mostra os eventos recebidos. O botão abre o Instagram para responder manualmente.
- A configuração de automações permite rascunho, ativação e pausa. Configure o retorno com espera em um fluxo que começou por mensagem recebida. Campanhas de comentário usam a resposta privada inicial. O provedor aplica a janela de mensagens.

O MCP oferece **instagram_easy_consultar** e **instagram_easy_operar**, com acesso ao workspace da credencial. Use os controles de ativação e publicação do servidor para permitir que um agente execute essas operações.

A conexão direta da Meta oferece o fluxo de Live e os botões de template usados na liberação de bônus. O encaminhamento da EasyCoexistence cobre mensagens, comentários e menções. A documentação do provedor está em [Partner API](https://easycoexistence.com/docs/partner-api), [Inbox](https://easycoexistence.com/docs/platforms/instagram-inbox-api) e [Automações](https://easycoexistence.com/docs/api/automations).

## Campanha guiada com o ChatGPT

Em **Configurações → Instagram via EasyCoexistence → Criar com o ChatGPT**, copie o prompt, responda às perguntas na conversa e confirme a estratégia. Cole o bloco JSON no Anzol. A revisão mostra o perfil selecionado, palavras-chave, mensagens, publicação e retorno. O rascunho é salvo pausado. Ative somente depois da revisão.

O **Essencial** usa palavras-chave em comentários e no Direct. O **Vendas** também permite boas-vindas no primeiro Direct, menu de opções e lembretes em fluxos que começam por mensagem. O operador registra o plano em **Admin → Workspaces**. A inscrição na página indica interesse. O plano **Operação** tem lista de interesse para a futura API oficial do WhatsApp Business com coexistência.

O ChatGPT ajuda a montar as mensagens e o gatilho. Os fluxos criados no Anzol executam passos de texto, escolha e espera na API. Cada disparo desse fluxo segue o texto já aprovado, sem chamadas a um modelo de IA.
