"use client";

import { useState } from "react";
import { scenarioLabels, simulateCampaign, type CampaignScenario, type CampaignSimulation } from "@/lib/funnels/simulation";

export default function CampaignSimulator(config: CampaignSimulation) {
  const [scenario, setScenario] = useState<CampaignScenario>("unclicked");
  const actions = simulateCampaign(config, scenario);

  return (
    <details className="panel mt-5 p-4">
      <summary className="cursor-pointer text-sm font-semibold">Simular automação</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted">Veja o que o funil faria com uma pessoa fictícia. A simulação é local.</p>
        <label className="block text-sm">
          Cenário
          <select
            className="mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm"
            value={scenario}
            onChange={(event) => setScenario(event.target.value as CampaignScenario)}
          >
            {Object.entries(scenarioLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <ol className="space-y-2" aria-live="polite">
          {actions.map((action, i) => (
            <li key={i} className="rounded-lg border border-border p-2 text-xs">
              {action.minutesAfterBonus !== undefined && (
                <p className="text-muted">{action.minutesAfterBonus} min após o bônus</p>
              )}
              <p className={action.outcome === "stop" ? "font-medium" : undefined}>{action.label}</p>
              {action.message && <p className="mt-1 whitespace-pre-wrap break-words">{action.message}</p>}
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
