import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LandingDemo } from "./landing-demo";
import { LandingStory } from "./landing-story";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Anzol | CRM de vendas no Direct do Instagram",
  description:
    "Responda comentários no Direct, organize os interessados e acompanhe quem precisa de retorno. Experimente uma campanha na página do Anzol.",
};

const faq = [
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
      "No piloto, o Anzol verifica a janela do Instagram e o estado da conversa antes de enviar o retorno agendado. Se a janela fechar antes do horário, o retorno fica como tarefa para a equipe.",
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
              Alguém comenta no seu Reel, pede o catálogo e a conversa some. Com o Anzol, ela vira uma oportunidade com origem, responsável e hora de voltar.
            </p>
            <div className={styles.actions}>
              <a className={styles.primary} href="#historia">Veja uma venda acontecer <span aria-hidden="true">↓</span></a>
              <a className={styles.secondary} href="#simulador">Ir para o simulador</a>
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
            <p>Para quem já recebe pedidos de catálogo, orçamento ou informações pelo Instagram.</p>
          </div>
          <div className={styles.offerCard}>
            <p>Preço proposto para o piloto</p>
            <strong>R$ 99 <small>/ mês por perfil</small></strong>
            <ul>
              <li>Automação de comentários e respostas no Direct</li>
              <li>Quadro do CRM com origem e responsável</li>
              <li>Tarefas e mensagens de retorno agendadas</li>
            </ul>
            <Link className={styles.primary} href="/login">Acessar o Anzol <span aria-hidden="true">↗</span></Link>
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
          <Link className={styles.primary} href="/login">Acessar o Anzol <span aria-hidden="true">↗</span></Link>
        </section>
      </main>

      <footer className={styles.footer}>
        <Brand />
        <a href="https://github.com/diegomtd/openreply">Código no GitHub</a>
      </footer>
    </div>
  );
}
