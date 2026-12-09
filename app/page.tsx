import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LandingDemo } from "./landing-demo";
import { LandingStory } from "./landing-story";
import { PilotSignup } from "./pilot-signup";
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
            <a href="#piloto">Piloto</a>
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

        <section className={styles.offer} id="piloto" aria-labelledby="offer-title">
          <div>
            <p className={styles.eyebrow}>PILOTO DO ANZOL</p>
            <h2 id="offer-title">Comece com um perfil.</h2>
            <p>Se você já recebe pedidos de catálogo ou orçamento pelo Instagram, inscreva seu perfil para começar.</p>
          </div>
          <div className={styles.offerCard}>
            <strong>R$ 99 <small>/ mês por perfil</small></strong>
            <ul>
              <li>Resposta no Direct a comentários elegíveis</li>
              <li>Quadro de vendas com a publicação que trouxe cada lead</li>
              <li>Tarefas e mensagens de retorno agendadas</li>
            </ul>
            <PilotSignup />
          </div>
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
