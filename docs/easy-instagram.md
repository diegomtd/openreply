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
