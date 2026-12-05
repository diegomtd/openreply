import type { Metadata } from "next";
import Link from "next/link";
import { LandingDemo } from "./landing-demo";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Anzol | Automação e vendas pelo Direct do Instagram",
  description:
    "Transforme comentários em conversas no Direct do Instagram. Simule uma automação do Anzol e veja como o lead entra no funil.",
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
    question: "Quando posso usar o CRM?",
    answer:
      "O quadro e os lembretes que aparecem na demonstração fazem parte da proposta do piloto. A automação de comentários para Direct já está no Anzol.",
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
            <a href="#simulador">Como funciona</a>
            <a href="#perguntas">Perguntas frequentes</a>
          </nav>
          <Link className={styles.login} href="/login">Entrar</Link>
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div>
            <p className={styles.eyebrow}>VENDAS PELO INSTAGRAM</p>
            <h1 id="hero-title">Seu próximo cliente já <em>comentou.</em></h1>
            <p className={styles.heroCopy}>
              Transforme comentários em conversas no Direct e descubra quais publicações trazem interessados para o seu negócio.
            </p>
            <div className={styles.actions}>
              <a className={styles.primary} href="#simulador">Simular automação <span aria-hidden="true">↓</span></a>
              <Link className={styles.secondary} href="/login">Acessar o Anzol <span aria-hidden="true">↗</span></Link>
            </div>
            <p className={styles.heroNote}>Teste a demonstração sem conectar seu Instagram.</p>
          </div>

          <div className={styles.heroExample} aria-label="Exemplo de um comentário que abre uma conversa">
            <div className={styles.exampleHeader}>
              <span className={styles.exampleMark} aria-hidden="true">↳</span>
              <strong>Do comentário ao Direct</strong>
              <span>Exemplo</span>
            </div>
            <div className={styles.heroPost}>
              <p>PUBLICAÇÃO</p>
              <strong>Quer receber<br />o catálogo?</strong>
              <span>Comente <b>CATÁLOGO</b></span>
            </div>
            <div className={styles.heroConversation}>
              <p><span>@marina.exemplo</span> Quero o catálogo!</p>
              <div className={styles.heroBubble}>
                Oi, Marina! Quer ver os modelos e valores?
              </div>
              <div className={styles.heroReply}>Quero ver os modelos <span aria-hidden="true">↗</span></div>
            </div>
          </div>
        </section>

        <LandingDemo />

        <section className={styles.pilot} aria-labelledby="pilot-title">
          <div>
            <p className={styles.eyebrow}>EM DESENVOLVIMENTO</p>
            <h2 id="pilot-title">Um lugar para cada conversa de venda.</h2>
            <p>
              A proposta do próximo piloto é juntar Direct, quadro de leads e lembretes. O seu time vê de qual post o interesse veio, quem precisa de retorno e onde a negociação parou.
            </p>
          </div>
          <div className={styles.pilotDetails}>
            <div><strong>Novos interessados</strong><span>Organize os contatos pela publicação de origem.</span></div>
            <div><strong>Aguardando retorno</strong><span>Priorize quem tem a janela de atendimento aberta.</span></div>
            <div><strong>Negociação concluída</strong><span>Marque o desfecho e veja quais posts trouxeram vendas.</span></div>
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
          <h2 id="cta-title">Qual post você usaria primeiro?</h2>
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
