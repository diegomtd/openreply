import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { issuePasswordLink, redeemPasswordLink, accessOrigin } from "@/lib/auth/activation";
import { checkPasswordStrength, MIN_PASSWORD_LENGTH } from "@/lib/auth/password";

export const metadata = { title: "Sua senha | Anzol", robots: { index: false }, referrer: "no-referrer" as const };

export default async function PasswordPage({ searchParams }: { searchParams: Promise<{token?: string; status?: string}> }) {
  const params = await searchParams;
  const token = typeof params.token === "string" && /^[a-f0-9]{64}$/.test(params.token) ? params.token : "";
  async function requestLink(data: FormData) {
    "use server";
    if (!accessOrigin()) redirect("/senha?status=offline");
    const email = z.email().safeParse(String(data.get("email") ?? "").trim().toLowerCase());
    if (email.success) await issuePasswordLink(email.data).catch(() => {});
    redirect("/senha?status=sent");
  }
  async function save(data: FormData) {
    "use server";
    const pass = String(data.get("password") ?? "");
    if (!checkPasswordStrength(pass).ok || pass.length > 128 || pass !== data.get("confirm")) {
      redirect("/senha?status=mismatch&token=" + token);
    }
    if (!await redeemPasswordLink(token, pass)) redirect("/senha?status=expired");
    redirect("/login?mode=senha&saved=1");
  }
  const field = "mt-2 w-full rounded-lg border border-border bg-surface px-3 py-3";
  const notices: Record<string, string> = {
    mismatch: "Confira o tamanho da senha e se os dois campos são iguais.",
    expired: "Link inválido ou vencido. Peça outro abaixo.",
    sent: "Se o e-mail tiver acesso ativo, você receberá um link válido por 30 minutos. Confira também o spam.",
    offline: "O serviço de e-mail está indisponível. Procure a equipe do Anzol.",
  };
  return <main className="horizonte-fundo grid min-h-screen place-items-center p-6">
    <section className="panel w-full max-w-md space-y-5 p-7">
      <Link href="/" className="text-accent font-semibold">Anzol</Link>
      <h1 className="text-2xl font-semibold">{token ? "Defina sua senha" : "Recuperar acesso"}</h1>
      {params.status && <p className="text-sm text-muted" role="status">{notices[params.status]}</p>}
      {params.status !== "sent" && <form action={token ? save : requestLink} className="grid gap-4">
        {token ? <>
          <label>Nova senha · mínimo de {MIN_PASSWORD_LENGTH} caracteres<input required name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} maxLength={128} className={field} /></label>
          <label>Repita a senha<input required name="confirm" type="password" autoComplete="new-password" maxLength={128} className={field} /></label>
        </> : <label>E-mail de acesso<input required name="email" type="email" autoComplete="email" maxLength={254} className={field} /></label>}
        <button className="rounded-lg bg-accent px-4 py-3 font-semibold text-on-accent">{token ? "Salvar senha" : "Receber link por e-mail"}</button>
      </form>}
      <Link href="/login" className="block text-sm text-accent">Voltar para o login</Link>
    </section>
  </main>;
}
