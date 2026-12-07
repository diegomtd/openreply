"use client";

import { useEffect, useState } from "react";

export type DashboardOffer = { id: string; title: string; message: string; href: string | null };

function recordActivity(offerId: string, event: "view" | "click") {
  return fetch("/api/platform/offer", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offerId, event }), keepalive: true,
  }).catch(() => null);
}

export function PlatformOfferBanner({ initial }: { initial: DashboardOffer | null }) {
  const [offer, setOffer] = useState(initial);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/platform/offer", { cache: "no-store", signal: controller.signal });
        if (response.ok) setOffer(await response.json());
        else if (response.status === 401) setOffer(null);
      } catch {
        // Keep the most recent known offer until the request succeeds.
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const id = offer?.id;
  useEffect(() => {
    if (id) void recordActivity(id, "view");
  }, [id]);

  if (!offer) return null;
  return (
    <aside aria-label="Oferta do Anzol" className="panel mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 p-4">
      <div>
        <p className="font-semibold">{offer.title}</p>
        <p className="mt-1 text-sm text-muted">{offer.message}</p>
      </div>
      {offer.href && <a className="btn-primary" href={offer.href} onClick={() => void recordActivity(offer.id, "click")}>Ver oferta</a>}
    </aside>
  );
}
