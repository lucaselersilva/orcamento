import Link from "next/link";
import { Building2, Calculator, Database, FileSpreadsheet, LayoutDashboard, LogOut, Users } from "lucide-react";
import { signOutAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

interface AppShellProps {
  userName?: string | null;
  userEmail?: string | null;
  children: React.ReactNode;
}

const navigation = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/works", label: "Obras", icon: Building2 },
  { href: "/suppliers", label: "Fornecedores", icon: Users },
  { href: "/references", label: "Bases oficiais", icon: Database },
];

export function AppShell({ userName, userEmail, children }: AppShellProps) {
  return (
    <div className="min-h-screen">
      <div className="mx-auto flex min-h-screen max-w-7xl gap-6 px-4 py-6 lg:px-6">
        <aside className="hidden w-72 shrink-0 rounded-[28px] border bg-card/90 p-6 shadow-[0_18px_48px_rgba(29,42,33,0.08)] lg:flex lg:flex-col">
          <div className="space-y-4">
            <Badge variant="accent" className="w-fit">
              MVP tecnico
            </Badge>
            <div>
              <h1 className="text-2xl font-semibold">Orcafacil</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Orçamentos de licitações com visão de obra, composição, BDI e curva ABC.
              </p>
            </div>
          </div>

          <Separator className="my-6" />

          <nav className="space-y-2">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto rounded-2xl bg-muted p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                <Calculator className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">{userName || "Usuario"}</p>
                <p className="text-xs text-muted-foreground">{userEmail}</p>
              </div>
            </div>
            <form action={signOutAction} className="mt-4">
              <Button variant="outline" className="w-full justify-start">
                <LogOut className="mr-2 h-4 w-4" />
                Sair
              </Button>
            </form>
          </div>
        </aside>

        <main className="flex-1 space-y-6 rounded-[28px] border bg-card/80 p-4 shadow-[0_18px_48px_rgba(29,42,33,0.06)] backdrop-blur sm:p-6">
          <div className="flex items-center justify-between rounded-[24px] bg-[linear-gradient(135deg,rgba(47,93,80,0.98),rgba(32,57,49,0.96))] px-5 py-5 text-primary-foreground">
            <div>
              <p className="text-xs uppercase tracking-[0.24em] text-primary-foreground/70">Construcao civil</p>
              <h2 className="mt-2 text-2xl font-semibold">MVP de orcamentacao para licitacoes</h2>
            </div>
            <FileSpreadsheet className="hidden h-10 w-10 text-primary-foreground/70 sm:block" />
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
