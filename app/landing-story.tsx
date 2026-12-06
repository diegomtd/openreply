"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "./landing-story.module.css";

const chapters = [
  {
    id: "comentario",
    label: "Publicação",
    heading: "Lance a linha com um Reel.",
    description: "A loja mostra a coleção da semana e pede para comentar CATÁLOGO. Marina comenta. O Anzol identifica a palavra e inicia a primeira resposta privada.",
  },
  {
    id: "direct",
    label: "Direct",
    heading: "Marina responde. A venda começa a andar.",
    description: "Ela quer ver os modelos. Quando responde no Direct, a equipe recebe uma conversa com contexto para continuar.",
  },
  {
    id: "funil",
    label: "Kanban",
    heading: "O interesse ganha um lugar no quadro.",
    description: "O cartão de Marina mostra a publicação de origem, a etapa e quem atende. A equipe sabe de onde ela veio e o que já aconteceu.",
  },
  {
    id: "retorno",
    label: "Retorno",
    heading: "Volte antes de a conversa esfriar.",
    description: "Agende um retorno enquanto a janela do Instagram permite. Se ela fechar, a mensagem vira uma tarefa para a equipe acompanhar.",
  },
] as const;

function ChapterFrame({ index }: { index: number }) {
  switch (index) {
    case 0:
      return (
        <div className={styles.reel}>
          <div>
            <small>COLEÇÃO DA SEMANA</small>
            <strong>Quer ver o catálogo?</strong>
            <span>Comente <b>CATÁLOGO</b></span>
          </div>
          <p><i aria-hidden="true">M</i><span><b>Marina</b> Quero o catálogo!</span></p>
        </div>
      );
    case 1:
      return (
        <div className={styles.chat}>
          <div className={styles.frameTitle}><i aria-hidden="true">M</i> <b>Direct de Marina</b></div>
          <p>Oi, Marina! Quer ver os modelos?</p>
          <p>Sim, me manda os valores?</p>
          <small>Resposta recebida</small>
        </div>
      );
    case 2:
      return (
        <div className={styles.board}>
          <strong>Funil da loja</strong>
          <div className={styles.boardColumns}>
            <div><span>Novo</span></div>
            <div>
              <span>Em conversa</span>
              <p><b>Marina</b><small>Reel do catálogo</small><small>Atende: Lucas</small></p>
            </div>
            <div><span>Proposta</span></div>
          </div>
        </div>
      );
    case 3:
      return (
        <div className={styles.follow}>
          <div className={styles.frameTitle}><i aria-hidden="true">↗</i> <b>Retorno para Marina</b></div>
          <p><b>Hoje, às 14h</b><br /> “Oi, conseguiu ver os modelos?”</p>
          <small>Se a janela fechar, criar tarefa</small>
        </div>
      );
    default:
      return null;
  }
}

function playCue(context: AudioContext, chapter: number) {
  const now = context.currentTime;
  const note = context.createOscillator();
  const volume = context.createGain();
  note.type = "sine";
  note.frequency.setValueAtTime(310 + chapter * 60, now);
  note.frequency.exponentialRampToValueAtTime(190 + chapter * 44, now + 0.2);
  volume.gain.setValueAtTime(0.001, now);
  volume.gain.exponentialRampToValueAtTime(0.105, now + 0.018);
  volume.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  note.connect(volume).connect(context.destination);
  note.addEventListener("ended", () => {
    note.disconnect();
    volume.disconnect();
  }, { once: true });
  note.start(now);
  note.stop(now + 0.25);
}

export function LandingStory() {
  const track = useRef<HTMLOListElement>(null);
  const active = useRef(0);
  const audio = useRef<AudioContext | null>(null);
  const sound = useRef(false);
  const [current, setCurrent] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundAvailable, setSoundAvailable] = useState(true);
  const [soundPending, setSoundPending] = useState(false);

  useEffect(() => {
    const list = track.current;
    if (!list || typeof IntersectionObserver === "undefined") return;
    const steps = Array.from(list.children);
    let frame = 0;

    function update() {
      frame = 0;
      const marker = window.innerHeight * 0.52;
      let next = 0;
      for (const [index, step] of steps.entries()) {
        if (step.getBoundingClientRect().top <= marker) next = index;
      }
      if (next === active.current) return;
      active.current = next;
      setCurrent(next);
      const context = audio.current;
      if (sound.current && context?.state === "running") playCue(context, next);
    }

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        schedule();
      } else {
        window.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    });
    observer.observe(list);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame);
      const context = audio.current;
      audio.current = null;
      sound.current = false;
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
  }, []);

  async function toggleSound() {
    if (sound.current) {
      sound.current = false;
      setSoundEnabled(false);
      return;
    }

    setSoundPending(true);
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      await context.resume();
      if (audio.current !== context) return;
      sound.current = true;
      setSoundEnabled(true);
      playCue(context, active.current);
    } catch {
      setSoundAvailable(false);
    } finally {
      setSoundPending(false);
    }
  }

  return (
    <section className={styles.story} id="historia" aria-labelledby="story-title">
      <div className={styles.inner}>
        <div className={styles.intro}>
          <div>
            <h2 id="story-title">Acompanhe uma oportunidade do começo ao retorno.</h2>
            <p>Role para seguir a conversa de Marina, do Reel ao próximo contato.</p>
          </div>
          {soundAvailable && (
            <button
              type="button"
              className={styles.sound}
              aria-pressed={soundEnabled}
              disabled={soundPending}
              onClick={toggleSound}
            >
              <span className={styles.soundIcon} aria-hidden="true"><i /><i /><i /></span>
              {soundEnabled ? "Silenciar" : "Ativar som"}
            </button>
          )}
          {!soundAvailable && <p className={styles.soundStatus} role="status">Som indisponível neste navegador.</p>}
        </div>

        <div className={styles.layout}>
          <ol className={styles.chapters} ref={track}>
            {chapters.map((chapter, index) => (
              <li className={styles.chapter} id={chapter.id} key={chapter.id}>
                <span className={styles.label}>{chapter.label}</span>
                <h3>{chapter.heading}</h3>
                <p>{chapter.description}</p>
                <div className={styles.mobileFrame} aria-hidden="true">
                  <ChapterFrame index={index} />
                </div>
              </li>
            ))}
          </ol>

          <div className={styles.sticky} data-story-stage={current} aria-hidden="true">
            <div className={styles.screen}>
              <Image
                className={styles.water}
                src="/landing/sob-a-agua.webp"
                width={1120}
                height={747}
                alt=""
                unoptimized
                loading="lazy"
              />
              <div className={styles.sceneHeader}>
                <span>{chapters[current].label}</span>
                <span>Exemplo de campanha</span>
              </div>
              <div className={styles.scenes}>
                {chapters.map((chapter, index) => (
                  <div key={chapter.id} className={styles.scene} data-current={index === current}>
                    <ChapterFrame index={index} />
                  </div>
                ))}
              </div>
              <div className={styles.progress}>
                {chapters.map((chapter, index) => (
                  <span key={chapter.id} data-reached={index <= current} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <a className={styles.jump} href="#simulador">Teste você mesmo <span aria-hidden="true">↓</span></a>
      </div>
    </section>
  );
}
