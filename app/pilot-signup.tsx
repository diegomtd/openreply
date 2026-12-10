"use client";

import { useActionState } from "react";
import { pilotPlans } from "@/lib/billing/plans";
import { submitPilotApplication } from "./pilot-actions";
import styles from "./landing.module.css";

const messages = {
  invalid: "Confira o e-mail e o nome de usuário do Instagram.",
  unavailable: "O envio está indisponível agora. Tente novamente em instantes.",
  received: "Inscrição recebida. A equipe vai falar com você pelo e-mail informado.",
};

export function PilotSignup() {
  const [state, action, pending] = useActionState(submitPilotApplication, null);
  const received = state?.status === "received";

  return (
    <div className={styles.pilotSignup}>
      {state?.status !== "received" && (
        <form action={action} aria-label="Inscrição no piloto">
          <label>
            Plano de interesse
            <select name="requestedPlan" defaultValue={state?.requestedPlan ?? "ESSENCIAL"} required>
              {pilotPlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}{plan.comingSoon ? " · lista de interesse" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Seu perfil no Instagram
            <input
              name="instagramUsername"
              placeholder="@sualoja"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={31}
              defaultValue={state?.instagramUsername}
            />
          </label>
          <label>
            E-mail para contato
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              defaultValue={state?.email}
            />
          </label>
          <p>Usaremos seu e-mail para falar com você sobre o piloto.</p>
          <button className={styles.primary} type="submit" disabled={pending}>
            {pending ? "Enviando…" : "Enviar inscrição"}
          </button>
        </form>
      )}
      <p className={styles.pilotStatus} role="status" data-error={state !== null && !received}>
        {state && messages[state.status]}
      </p>
    </div>
  );
}
