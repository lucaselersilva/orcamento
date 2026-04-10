import Link from "next/link";
import { signInAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const params = await searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-[32px] border bg-[linear-gradient(135deg,rgba(47,93,80,0.98),rgba(33,58,49,0.94))] p-8 text-primary-foreground shadow-[0_24px_60px_rgba(29,42,33,0.14)]">
          <p className="text-sm uppercase tracking-[0.28em] text-primary-foreground/70">Orcafacil</p>
          <h1 className="mt-6 max-w-md text-4xl font-semibold leading-tight">
            Orquestre edital, quantitativos e preco final em um unico fluxo.
          </h1>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {[
              "Obras e orcamentos centralizados",
              "Planilha hierarquica com subtotal e BDI",
              "Composicoes de custo e curva ABC",
              "Upload simples de PDF do edital",
            ].map((item) => (
              <div key={item} className="rounded-2xl border border-white/10 bg-white/10 p-4 text-sm">
                {item}
              </div>
            ))}
          </div>
        </div>

        <Card className="border-white/60">
          <CardHeader>
            <CardTitle>Acessar plataforma</CardTitle>
            <CardDescription>Entre com e-mail e senha para continuar.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <MessageBanner type="error" message={params.error} />
            <MessageBanner type="success" message={params.success} />
            <form action={signInAction} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" name="email" type="email" placeholder="voce@empresa.com" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Senha</Label>
                <Input id="password" name="password" type="password" placeholder="******" required />
              </div>
              <SubmitButton className="w-full" pendingLabel="Entrando...">
                Entrar
              </SubmitButton>
            </form>
            <p className="text-sm text-muted-foreground">
              Ainda nao tem conta?{" "}
              <Link href="/register" className="font-semibold text-primary">
                Criar acesso
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
