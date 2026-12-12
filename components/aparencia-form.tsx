"use client";

import { useEffect, useState } from "react";
import { ACENTOS, normalizarAparencia, type Acento } from "@/lib/tema";
import { EVENTO_APARENCIA } from "@/components/dashboard-shell";

export default function AparenciaForm({ podeEditar }: { podeEditar: boolean }) {
  const [cor, setCor] = useState<Acento | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/workspace/settings", { signal: controller.signal })
      .then((r) => r.json()).then((r) => {
        if (!r.success) throw new Error();
        setCor(normalizarAparencia(r.data).acento);
      }).catch(() => { if (!controller.signal.aborted) setNotice("Falha ao consultar a cor."); });
    return () => controller.abort();
  }, []);
  async function save(acento: Acento) {
    setSaving(true);
    try {
      const response = await fetch("/api/workspace/settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uiAcento: acento }),
      });
      if (!response.ok) throw new Error();
      setCor(acento);
      window.dispatchEvent(new CustomEvent(EVENTO_APARENCIA, { detail: { acento } }));
      setNotice("Cor salva para a equipe.");
    } catch { setNotice("Não foi possível salvar a cor."); }
    finally { setSaving(false); }
  }
  return <section className="panel p-5">
    <h2 className="font-semibold">Cor de destaque</h2>
    <div className="mt-3 flex flex-wrap gap-2">{ACENTOS.map(({ id, nome, amostra }) => (
      <button type="button" key={id} disabled={!cor || !podeEditar || saving} aria-pressed={cor === id}
        className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm aria-pressed:border-accent"
        onClick={() => save(id)}>
        <span className="h-4 w-4 rounded-full" style={{ backgroundColor: amostra }} />{nome}
      </button>
    ))}</div>
    <p role="status" className="text-sm text-muted">{notice}</p>
  </section>;
}
