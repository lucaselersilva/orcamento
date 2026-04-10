import Link from "next/link";
import { signUpAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const params = await searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Criar conta</CardTitle>
          <CardDescription>Cadastre um usuario para comecar a montar seu orcamento.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <MessageBanner type="error" message={params.error} />
          <MessageBanner type="success" message={params.success} />
          <form action={signUpAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="full_name">Nome</Label>
              <Input id="full_name" name="full_name" placeholder="Equipe Orcafacil" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" name="email" type="email" placeholder="voce@empresa.com" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Senha</Label>
              <Input id="password" name="password" type="password" placeholder="Minimo de 6 caracteres" required />
            </div>
            <SubmitButton className="w-full" pendingLabel="Criando conta...">
              Criar conta
            </SubmitButton>
          </form>
          <p className="text-sm text-muted-foreground">
            Ja tem acesso?{" "}
            <Link href="/login" className="font-semibold text-primary">
              Entrar
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
