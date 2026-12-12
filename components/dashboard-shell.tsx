"use client";

import { useEffect, useState } from "react";
import Sidebar from "@/components/sidebar";
import { PlatformOfferBanner, type DashboardOffer } from "@/components/platform-offer-banner";
import TopBar, { type ContaResumo } from "@/components/top-bar";
import DeadAccountBanner from "@/components/dead-account-banner";
import { type Aparencia } from "@/lib/tema";

interface DeadAccount {
  id: string;
  username: string;
  tokenInvalidAt: string;
  tokenInvalidReason: string | null;
}

interface DashboardShellProps {
  children: React.ReactNode;
  workspaceName: string;
  platformAdmin?: boolean;
  activeOffer?: DashboardOffer | null;
  /// Cor de destaque do workspace (Configurações → Aparência).
  aparencia: Aparencia;
  accounts: ContaResumo[];
  /// Contas cujo token a Meta recusou. Enquanto houver alguma, nada envia.
  deadAccounts: DeadAccount[];
}

/** Evento que a tela de Aparência dispara para repintar na hora, sem recarregar. */
export const EVENTO_APARENCIA = "anzol:aparencia";

export default function DashboardShell({
  children,
  workspaceName,
  platformAdmin,
  activeOffer,
  aparencia: aparenciaInicial,
  accounts,
  deadAccounts,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [aparencia, setAparencia] = useState(aparenciaInicial);
  useEffect(() => {
    function aoMudar(evento: Event) {
      const detalhe = (evento as CustomEvent<Partial<Aparencia>>).detail;
      setAparencia((atual) => ({ ...atual, ...detalhe }));
    }
    window.addEventListener(EVENTO_APARENCIA, aoMudar);
    return () => window.removeEventListener(EVENTO_APARENCIA, aoMudar);
  }, []);

  return (
    // h-dvh, not h-screen: on mobile browsers the URL bar eats into 100vh, which
    // would push the composer and pagination controls below the fold.
    <div
      data-tema="auto"
      data-acento={aparencia.acento}
      className="flex h-dvh overflow-hidden horizonte-fundo text-foreground"
    >
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        workspaceName={workspaceName}
        platformAdmin={platformAdmin}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          onMenuClick={() => setSidebarOpen(true)}
          accounts={accounts}
        />

        {/* Acima do conteúdo e fora da área rolável: com o token morto nada
            funciona, então o aviso não pode sair de vista ao rolar. */}
        <DeadAccountBanner accounts={deadAccounts} />

        <main className="flex-1 overflow-y-auto">
          <div className="px-4 lg:px-8 py-5 sm:py-8 max-w-7xl mx-auto">
            <PlatformOfferBanner initial={activeOffer ?? null} />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
