import type { Metadata } from "next";
import Image from "next/image";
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
      "O Anzol confere a janela do Instagram antes de enviar um retorno agendado. Se a janela fechar, o retorno fica como tarefa para a equipe. Uma nova mensagem da pessoa abre outra janela de atendimento.",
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
    question: "Como vai funcionar o WhatsApp no plano Operação?",
    answer:
      "A integração está em preparação. A ideia é manter o mesmo número elegível no app WhatsApp Business e no CRM usando a API oficial. A Meta pode cobrar pelas mensagens da API conforme a categoria e o país.",
  },
  {
    question: "O que acontece depois que eu me inscrevo?",
    answer:
      "A equipe entra em contato pelo e-mail informado para confirmar o acesso e combinar a conexão do primeiro perfil.",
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
              Alguém pede o catálogo no seu Reel e você só vê no dia seguinte. O Anzol manda a primeira resposta no Direct, organiza os interessados e lembra sua equipe de retomar a conversa.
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
            <div><strong>Aguardando retorno</strong><span>Agende uma tarefa ou uma mensagem quando a janela do Instagram estiver aberta.</span></div>
            <div><strong>Negociação concluída</strong><span>Marque o desfecho e veja quais posts trouxeram vendas.</span></div>
          </div>
        </section>

        <section className={styles.pilot} aria-labelledby="strategy-title">
          <div>
            <h2 id="strategy-title">Descreva seu negócio. Saia com a primeira campanha.</h2>
            <p>O ChatGPT pergunta o que você vende, quem compra e o que a pessoa deve receber. Você revisa a copy, importa o rascunho no Anzol e escolhe quando ativar.</p>
          </div>
          <div className={styles.pilotDetails}>
            <div><strong>Uma campanha com a sua voz</strong><span>Use exemplos reais do seu atendimento para escrever a mensagem e escolher a palavra-chave.</span></div>
            <div><strong>Disparos sem tokens de IA</strong><span>O Anzol roda o fluxo salvo e envia o texto aprovado pela API oficial.</span></div>
            <div><strong>O que acontece depois do link</strong><span>Veja qual Reel trouxe a conversa, quem cuida dela e quando a equipe precisa voltar.</span></div>
          </div>
        </section>

        <section className={styles.plans} id="piloto" aria-labelledby="offer-title">
          <div className={styles.plansHeading}>
            <h2 id="offer-title">Escolha o plano para seu Direct.</h2>
            <p>Comece com o perfil profissional que já recebe perguntas de clientes.</p>
          </div>
          <div className={styles.planGrid}>
            {pilotPlans.map((plan) => (
              <article className={styles.offerCard} key={plan.id}>
                <h3>{plan.name}</h3>
                {plan.comingSoon && <p>Em preparação</p>}
                <strong>R$ {plan.monthlyPrice} <small>{plan.comingSoon ? "/ mês, valor previsto" : "/ mês por perfil"}</small></strong>
                <p>{plan.description}</p>
                <ul>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                {plan.comingSoon && <p>Tarifas aplicáveis da Meta são cobradas à parte.</p>}
              </article>
            ))}
          </div>
          <div className={styles.signupCard}>
            <div>
              <h3>Inscreva seu perfil</h3>
              <p>Selecione o plano e informe seu perfil. A equipe fala com você para combinar os próximos passos.</p>
            </div>
            <PilotSignup />
          </div>
          <p className={styles.comparison}>
            A <a href="https://thezio.co/">theZio</a> já automatiza o envio do link no Direct. O Anzol acompanha também o que vem depois, com origem por publicação, etapa da venda, responsável e próximo retorno.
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
      </footer>
    </div>
  );
}
