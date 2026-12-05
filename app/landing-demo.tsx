"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import styles from "./landing.module.css";

const recipes = {
  catalogo: {
    label: "Enviar catálogo",
    keyword: "CATÁLOGO",
    comment: "Quero o catálogo!",
    opening: "Oi, Marina! Posso te mostrar os modelos do catálogo?",
    reply: "Quero ver os modelos",
    next: "Claro! Qual tipo de produto você está procurando?",
    post: "Coleção da semana",
  },
  guia: {
    label: "Entregar guia",
    keyword: "GUIA",
    comment: "Manda o guia!",
    opening: "Oi, Marina! Quer receber o guia que mostrei no Reel?",
    reply: "Quero o guia",
    next: "Aqui está o guia. Qual parte você quer colocar em prática?",
    post: "Reel sobre organização",
  },
  orcamento: {
    label: "Pedir orçamento",
    keyword: "ORÇAMENTO",
    comment: "Quero um orçamento",
    opening: "Oi, Marina! Quer falar sobre o seu orçamento?",
    reply: "Quero um orçamento",
    next: "Me conta o que você precisa e para quando.",
    post: "Veja nosso trabalho",
  },
} as const;

type RecipeKey = keyof typeof recipes;
type Stage = 0 | 1 | 2 | 3;
type Result = "waiting" | "unmatched" | "sent" | "replied";

const steps: { id: string; stage: Stage; title: string; description: string }[] = [
  {
    id: "comentario",
    stage: 0,
    title: "Escolha o gatilho.",
    description: "Escolha a publicação e a palavra que a pessoa deve comentar. Troque o objetivo da campanha para experimentar outro exemplo.",
  },
  {
    id: "direct",
    stage: 1,
    title: "Veja o Direct que sai.",
    description: "Simule um comentário. A primeira DM faz uma pergunta e convida a pessoa a responder.",
  },
  {
    id: "crm",
    stage: 2,
    title: "Acompanhe o interessado.",
    description: "A resposta vira um cartão com a origem da conversa, a etapa e a próxima ação.",
  },
  {
    id: "retorno",
    stage: 3,
    title: "Decida a hora do retorno.",
    description: "Com a janela aberta, agende uma mensagem. Com a janela fechada, a equipe recebe uma tarefa.",
  },
];

function words(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .split(/[^\p{L}\p{N}]+/u);
}

export function LandingDemo() {
  const [recipeKey, setRecipeKey] = useState<RecipeKey>("catalogo");
  const recipe = recipes[recipeKey];
  const [comment, setComment] = useState<string>(recipe.comment);
  const [result, setResult] = useState<Result>("waiting");
  const [windowOpen, setWindowOpen] = useState(true);
  const [stage, setStage] = useState<Stage>(0);
  const story = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!story.current || typeof IntersectionObserver === "undefined") return;
    const sections = Array.from(story.current.querySelectorAll<HTMLElement>("[data-stage]"));
    const observer = new IntersectionObserver(
      (entries) => {
        const current = entries.find((entry) => entry.isIntersecting);
        const index = current && sections.indexOf(current.target as HTMLElement);
        if (index === 0 || index === 1 || index === 2 || index === 3) setStage(index);
      },
      { rootMargin: "-28% 0px -42% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  function chooseRecipe(key: RecipeKey) {
    setRecipeKey(key);
    setComment(recipes[key].comment);
    setResult("waiting");
    setWindowOpen(true);
  }

  function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWindowOpen(true);
    setResult(words(comment).includes(words(recipe.keyword)[0]) ? "sent" : "unmatched");
  }

  const sent = result === "sent" || result === "replied";
  const replied = result === "replied";

  return (
    <section className={styles.demo} id="simulador" aria-labelledby="demo-title">
      <div className={styles.demoIntro}>
        <p className={styles.eyebrow}>DEMONSTRAÇÃO INTERATIVA</p>
        <h2 id="demo-title">Experimente o caminho do lead.</h2>
        <p>Escolha um objetivo, escreva um comentário e responda pelo Direct de exemplo.</p>
        <div className={styles.recipes} aria-label="Objetivo da campanha">
          {(Object.keys(recipes) as RecipeKey[]).map((key) => (
            <button type="button" key={key} aria-pressed={key === recipeKey} onClick={() => chooseRecipe(key)}>
              {recipes[key].label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.demoLayout}>
        <div className={styles.story} ref={story}>
          {steps.map(({ id, stage: step, title, description }) => (
            <section className={styles.storyStep} id={id} data-stage={step} key={id}>
              <p>{["PUBLICAÇÃO", "DIRECT", "CRM", "FOLLOW-UP"][step]}</p>
              <h3>{title}</h3>
              <p>{description}</p>
            </section>
          ))}
        </div>

        <div className={styles.console}>
          <div className={styles.consoleHeader}>
            <strong>Simulador de campanha</strong>
            <span>Dados fictícios</span>
          </div>
          <div className={styles.consoleProgress} aria-hidden="true">
            {["Comentário", "Direct", "Lead", "Retorno"].map((label, index) => (
              <span data-current={stage === index} key={label}>{label}</span>
            ))}
          </div>
          <div className={styles.consoleBody}>
            <form className={styles.commentForm} onSubmit={simulate}>
              <label htmlFor="demo-comment">Comentário na publicação</label>
              <p>Palavra da campanha <strong>{recipe.keyword}</strong></p>
              <div>
                <input
                  id="demo-comment"
                  value={comment}
                  onChange={(event) => { setComment(event.target.value); setResult("waiting"); }}
                  maxLength={120}
                  required
                  autoComplete="off"
                />
                <button type="submit" disabled={!comment.trim()}>Testar</button>
              </div>
            </form>

            <section className={styles.direct} aria-label="Conversa demonstrativa">
              <p className={styles.directTitle}><span aria-hidden="true">↗</span> Direct de Marina</p>
              <div className={styles.messages} aria-live="polite">
                {sent ? (
                  <>
                    <p className={styles.outgoing}>{recipe.opening}</p>
                    {replied ? (
                      <>
                        <p className={styles.incoming}>{recipe.reply}</p>
                        <p className={styles.outgoing}>{recipe.next}</p>
                      </>
                    ) : (
                      <button type="button" className={styles.reply} onClick={() => setResult("replied")}>{recipe.reply}</button>
                    )}
                  </>
                ) : (
                  <p className={styles.empty}>{result === "unmatched"
                    ? "O comentário não contém a palavra da campanha. Nenhuma DM simulada."
                    : "A primeira mensagem aparece quando o comentário corresponde ao gatilho."}</p>
                )}
              </div>
            </section>

            <div className={styles.lead} role="status">
              <p>Prévia do CRM</p>
              {replied ? (
                <>
                  <strong>Marina <span>Em conversa</span></strong>
                  <span>{recipe.post} · Respondeu no Direct</span>
                </>
              ) : (
                <span>{sent ? "DM simulada. Aguardando resposta para criar o cartão." : "O cartão aparece após a resposta no Direct."}</span>
              )}
            </div>
            {replied && (
              <div className={styles.followDemo}>
                <strong>Próximo retorno</strong>
                <div className={styles.followModes} aria-label="Janela de mensagens na simulação">
                  <button type="button" aria-pressed={windowOpen} onClick={() => setWindowOpen(true)}>Janela aberta</button>
                  <button type="button" aria-pressed={!windowOpen} onClick={() => setWindowOpen(false)}>Janela fechada</button>
                </div>
                <p role="status">{windowOpen
                  ? "Mensagem agendada na simulação para daqui a 1 hora."
                  : "Tarefa criada na simulação. Aguarde nova interação no Direct."}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
