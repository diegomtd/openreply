import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth, signIn } from "@/lib/auth";
import { getCampaignTemplate } from "@/lib/templates/campaign-templates";

export const metadata = {
  title: "Entrar — Anzol",
  description: "Entre para gerenciar suas automações de comentário para DM no Instagram.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    saved?: string;
    checkEmail?: string;
    callbackUrl?: string;
    template?: string;
    mode?: string;
    error?: string;
  }>;
}) {
  const params = await searchParams;
  const checkEmail = params.checkEmail === "1";
  const usePassword = params.mode !== "link";
  const selectedTemplate = getCampaignTemplate(params.template);
  const templateCallbackUrl = selectedTemplate
    ? `/campaigns/new?template=${selectedTemplate.slug}`
    : null;
  const target = params.callbackUrl;
  const callbackUrl = typeof target === "string" && /^\/(dashboard|settings|crm|inbox|invite|contacts|campaigns|admin|automations|logs|overview)([/?#]|$)/.test(target) && !target.includes("\\")
    ? target : templateCallbackUrl ?? "/dashboard";
  if ((await auth())?.user?.id) redirect(callbackUrl);
  const templateQuery = params.template
    ? `&template=${encodeURIComponent(params.template)}`
    : "";

  async function sendMagicLink(formData: FormData) {
    "use server";
    try {
      await signIn("resend", {
        email: String(formData.get("email") ?? "").trim().toLowerCase(),
        redirectTo: callbackUrl,
      });
    } catch (error) {
      if (error instanceof AuthError) redirect("/login?mode=link&error=1");
      throw error;
    }
  }

  async function loginWithPassword(formData: FormData) {
    "use server";
    try {
      await signIn("credentials", {
        email: String(formData.get("email") ?? ""),
        password: String(formData.get("password") ?? ""),
        redirectTo: callbackUrl,
      });
    } catch (error) {
      // O próprio signIn() usa redirect() por baixo para levar ao
      // callbackUrl no sucesso, o que também lança — precisa deixar passar,
      // senão um login CERTO cairia aqui e voltaria pra tela de erro.
      if (error instanceof AuthError) {
        redirect(`/login?mode=senha&error=1${templateQuery}`);
      }
      throw error;
    }
  }

  return (
    <div className="horizonte-fundo min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent ring-1 ring-inset ring-accent/25">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="14" cy="4" r="1.6" />
                <path d="M14 5.6v8a4.5 4.5 0 1 1-9 0V11l2.5 2" />
            </svg>
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Anzol
          </h1>
          <p className="text-muted text-sm leading-relaxed mt-2">
            {selectedTemplate
              ? `Entre para usar o modelo ${selectedTemplate.title}.`
              : "Entre para acompanhar as conversas do seu Instagram."}
          </p>
        </div>

        <div className="panel p-8">
          {params.saved === "1" && <p role="status" className="mb-4 text-sm text-accent">Senha salva. Entre com a nova senha.</p>}
          {selectedTemplate && !checkEmail && (
            <div className="mb-5 border border-accent/20 bg-accent/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">
                Modelo escolhido
              </p>
              <p className="mt-2 text-sm font-semibold text-foreground">
                {selectedTemplate.title}
              </p>
            </div>
          )}

          {checkEmail ? (
            <div className="text-center py-4">
              <h2 className="text-lg font-semibold mb-2">Confira seu e-mail</h2>
              <p className="text-sm text-muted">
                Mandamos um link de acesso. Abra nesta mesma máquina para
                continuar.
              </p>
            </div>
          ) : usePassword ? (
            <>
              {params.error && (
                <p className="mb-4 text-sm text-error">
                  E-mail ou senha incorretos. Se errou várias vezes seguidas,
                  espere alguns minutos e tente de novo.
                </p>
              )}
              <form action={loginWithPassword} className="space-y-5">
                <div className="space-y-2">
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-foreground"
                  >
                    Seu e-mail
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="voce@email.com"
                    className="w-full px-4 py-3 rounded bg-surface border border-border text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none transition-colors"
                  />
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-foreground"
                  >
                    Senha
                  </label>
                  <input
                    id="password"
                    name="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className="w-full px-4 py-3 rounded bg-surface border border-border text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none transition-colors"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 rounded bg-accent px-6 py-3.5 text-sm font-semibold text-on-accent transition-all"
                >
                  Entrar
                </button>
              </form>
              <p className="mt-4 text-center text-xs text-muted">
                <Link href="/senha" className="text-accent hover:underline">Esqueci minha senha</Link>
                <span className="mx-2">·</span>
                <Link href={`/login?mode=link${templateQuery}&callbackUrl=${encodeURIComponent(callbackUrl)}`} className="text-accent hover:underline">Entrar por e-mail</Link>
              </p>
            </>
          ) : (
            <>
              {params.error && <p role="alert" className="mb-3 text-sm text-error">Não foi possível enviar o link. Confira seu acesso ou use a senha.</p>}
              <form action={sendMagicLink} className="space-y-5">
                <div className="space-y-2">
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-foreground"
                  >
                    Seu e-mail
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="voce@email.com"
                    className="w-full px-4 py-3 rounded bg-surface border border-border text-sm text-foreground placeholder:text-muted/70 focus:border-accent/40 focus:outline-none transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 rounded bg-accent px-6 py-3.5 text-sm font-semibold text-on-accent transition-all"
                >
                  Receber link de acesso
                </button>
              </form>
              <p className="mt-4 text-center text-xs text-muted">
                Tem e-mail e senha?{" "}
                <Link
                  href={`/login?mode=senha${templateQuery}&callbackUrl=${encodeURIComponent(callbackUrl)}`}
                  className="text-accent hover:underline"
                >
                  entre por aqui
                </Link>
              </p>
            </>
          )}
        </div>
        <p className="mt-5 text-center text-sm text-muted">Primeiro acesso? <Link className="text-accent" href="/#piloto">Escolha seu plano</Link></p>
      </div>
    </div>
  );
}
