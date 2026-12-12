import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Anzol — Automação de comentário para DM no Instagram",
  description:
    "Organize pedidos de orçamento, responda comentários no Direct e acompanhe cada oportunidade do Instagram com sua equipe.",
  keywords: [
    "automação instagram",
    "comentário para dm",
    "resposta privada instagram",
    "alternativa manychat",
    "automação de dm",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="h-full dark">
      <body className="min-h-full bg-background text-foreground font-sans antialiased">
        {children}
        {process.env.ANZOL_ANALYTICS === "1" && <Analytics />}
      </body>
    </html>
  );
}
