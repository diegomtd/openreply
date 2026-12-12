import type { Metadata } from "next";
import Image from "next/image";
import { Analytics } from "@vercel/analytics/next";
import Link from "next/link";
import { LandingDemo } from "./landing-demo";
import { LandingStory } from "./landing-story";
import { PilotSignup } from "./pilot-signup";
import { pilotPlans } from "@/lib/billing/plans";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Anzol | CRM de vendas no Direct do Instagram",
  description:
    "Responda comentários no Direct, acompanhe quem pediu um catálogo ou orçamento e agende retornos. Conheça o piloto do Anzol para Instagram.",
};

const faq = [
  {
    question: "Como o Anzol se conecta ao meu perfil?",
    answer:
      "A conexão usa a API oficial da Meta. Você autoriza pelo Instagram, sem informar sua senha ao Anzol. As mensagens seguem as permissões e os limites do Instagram.",
  },
  {
    question: "Qual conta do Instagram posso conectar?",
    answer:
      "O Instagram exige uma conta profissional, Comercial ou de Criador de Conteúdo. Você autoriza a conexão no próprio Instagram.",
  },
  {
    question: "O que acontece quando alguém só comenta?",
    answer:
      "O Anzol pode enviar a primeira resposta privada ao comentário elegível. A conversa continua quando a pessoa interage no Direct e abre a janela de atendimento do Instagram.",
  },
  {
    question: "Como funciona o retorno automático?",
    answer:
      "No Vendas, o retorno automático depende de uma interação válida e da janela do Instagram. Pela EasyCoexistence, o retorno é configurado no fluxo iniciado por uma mensagem recebida. No CRM você também pode criar uma tarefa para o vendedor.",
  },
  {
    question: "Onde respondo ao cliente?",
    answer: "Com a conexão pela EasyCoexistence, o Anzol registra as novas mensagens e abre o Instagram para a resposta manual. Na conexão direta da Meta, quando liberada, você também pode responder no painel.",
  },
  {
    question: "Posso atender com minha equipe?",
    answer:
      "Sim. Cada conversa no quadro pode ter um responsável. Você pode dar permissões diferentes para quem edita campanhas, atende ou só acompanha os resultados.",
  },
  {
    question: "A automação consome tokens de IA a cada mensagem?",
    answer:
      "Os fluxos usam as regras e os textos que você aprovou. Cada envio do Anzol roda pela API do canal, sem consumir tokens de IA. O uso do ChatGPT na criação segue o plano do próprio ChatGPT.",
  },
  {
    question: "O que é a coexistência do WhatsApp Business?",
    answer:
      "O plano Operação está em lista de espera. A coexistência permite usar um número elegível no aplicativo WhatsApp Business e na API oficial ao mesmo tempo. A disponibilidade depende da Meta e da conta. Tarifas de mensagens podem ser cobradas à parte.",
  },
  {
    question: "O que acontece depois que eu me inscrevo?",
    answer:
      "Após a aprovação do piloto, você recebe um link por e-mail para criar a senha. Entre, conecte o perfil profissional e teste sua campanha. O plano Operação só registra seu interesse por enquanto.",
  },
];

function Brand() {
  return (
    <Link className={styles.brand} href="/" aria-label="Anzol, página inicial">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M16.5 6.5V17a5 5 0 0 1-10 0v-3m0 0 3.5 3.5M6.5 14 3 17.5M12 9.5h9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16.5" cy="4.5" r="2" stroke="currentColor" strokeWidth="2" />
      </svg>
      Anzol
    </Link>
  );
}

export default function LandingPage() {
  return (
    <div className={styles.site} lang="pt-BR">
      <header className={styles.header}>
        <div className={styles.nav}>
          <Brand />
          <nav aria-label="Página de vendas" className={styles.navLinks}>
            <a href="#historia">Como funciona</a>
            <a href="#simulador">Simulador</a>
            <a href="#piloto">Planos</a>
          </nav>
          <Link className={styles.login} href="/login">Entrar</Link>
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <picture className={styles.heroArt}>
            <source media="(max-width: 680px)" srcSet="/landing/boia-mobile.webp" />
            <Image
              src="/landing/boia-desktop.webp"
              alt=""
              width={1536}
              height={1024}
              unoptimized
              loading="eager"
              fetchPriority="high"
            />
          </picture>
          <div className={styles.heroInner}>
            <p className={styles.eyebrow}>CRM PARA VENDER PELO INSTAGRAM</p>
            <h1 id="hero-title">Quantas vendas ficaram <em>sem resposta</em> no seu Direct?</h1>
            <p className={styles.heroCopy}>
              O cliente comenta “preço” no seu Reel. O Anzol responde no Direct e mostra à equipe quem pediu orçamento, quem já recebeu proposta e quem ainda espera uma resposta.
            </p>
            <div className={styles.actions}>
              <a className={styles.primary} href="#piloto">Quero participar do piloto <span aria-hidden="true">↓</span></a>
              <a className={styles.secondary} href="#historia">Veja uma venda acontecer</a>
            </div>
          </div>
        </section>

        <LandingStory />
        <LandingDemo />

        <section className={styles.pilot} id="crm" aria-labelledby="pilot-title">
          <div>
            <h2 id="pilot-title">Veja quem está a um passo da compra.</h2>
            <p>
              No CRM do Direct, cada interessado tem uma etapa, um responsável e um próximo passo. O quadro liga a negociação à conversa e à publicação de origem.
            </p>
          </div>
          <div className={styles.pilotDetails}>
            <div><strong>Novos interessados</strong><span>Organize os contatos pela publicação de origem.</span></div>
            <div><strong>Aguardando retorno</strong><span>Agende uma tarefa. No Vendas, configure retornos automáticos nos fluxos elegíveis.</span></div>
            <div><strong>Negociação concluída</strong><span>Marque a negociação como ganha ou perdida e confira a origem quando disponível.</span></div>
          </div>
        </section>

        <section className={styles.pilot} aria-labelledby="strategy-title">
          <div>
            <h2 id="strategy-title">Descreva seu negócio. Saia com a primeira campanha.</h2>
            <p>O ChatGPT pergunta o que você vende, quem compra e o que a pessoa deve receber. Você revisa a copy, importa o rascunho no Anzol e escolhe quando ativar.</p>
          </div>
          <div className={styles.pilotDetails}>
            <div><strong>Uma campanha com a sua voz</strong><span>Use exemplos sem dados pessoais para escrever a mensagem e escolher a palavra-chave.</span></div>
            <div><strong>Disparos sem tokens de IA</strong><span>O Anzol roda o fluxo salvo e envia o texto aprovado pela API oficial.</span></div>
            <div><strong>O que acontece depois do link</strong><span>Veja qual Reel trouxe a conversa, quem cuida dela e quando a equipe precisa voltar.</span></div>
          </div>
        </section>

        <section className={styles.plans} id="piloto" aria-labelledby="offer-title">
          <div className={styles.plansHeading}>
            <h2 id="offer-title">Escolha o plano para seu Direct.</h2>
            <p>O Essencial e o Vendas incluem um perfil do Instagram. Para usar também o WhatsApp, entre na lista do Operação.</p>
          </div>
          <div className={styles.planGrid}>
            {pilotPlans.map((plan) => (
              <article className={styles.offerCard} data-plan={plan.id} key={plan.id}>
                <h3>{plan.name}</h3>
                {plan.comingSoon && <p>Em preparação</p>}
                <strong>R$ {plan.monthlyPrice} <small>{plan.comingSoon ? "/ mês, valor previsto" : "/ mês por perfil"}</small></strong>
                <p>{plan.description}</p>
                <ul>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                {plan.comingSoon && <p>Tarifas aplicáveis da Meta são cobradas à parte.</p>}
                <a className={styles.pickPlan} href={"#inscricao-" + plan.id}>
                  {plan.comingSoon ? "Entrar na lista de espera" : "Escolher " + plan.name}
                </a>
              </article>
            ))}
          </div>
          <div className={styles.signupCard} id="inscricao">

            <div>
              <h3>Inscreva seu perfil</h3>
              <p>Após a aprovação, você recebe por e-mail um link para criar sua senha. A inscrição não gera cobrança.</p>
            </div>
            <PilotSignup />
          </div>
          <p className={styles.comparison}>
            Os fluxos fixos enviam as mensagens que você aprovou, sem usar tokens de IA por envio. O uso do ChatGPT na criação segue o seu plano do ChatGPT.
          </p>
        </section>

        <section className={styles.faq} id="perguntas" aria-labelledby="faq-title">
          <h2 id="faq-title">Perguntas frequentes</h2>
          <div>
            {faq.map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={styles.cta} aria-labelledby="cta-title">
          <h2 id="cta-title">Use seu próximo Reel para abrir conversas.</h2>
          <a className={styles.primary} href="#piloto">Quero participar do piloto <span aria-hidden="true">↑</span></a>
        </section>
      </main>

      <footer className={styles.footer}>
        <Brand />
        <Link href="/privacy">Privacidade</Link>
        <Link href="/terms">Termos</Link>
      </footer>
      {process.env.ANZOL_ANALYTICS === "1" && <Analytics />}
    </div>
  );
}
