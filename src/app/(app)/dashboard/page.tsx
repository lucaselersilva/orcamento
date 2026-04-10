import Link from "next/link";
import { ArrowRight, Building2 } from "lucide-react";
import { MessageBanner } from "@/components/message-banner";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { summarizeWork } from "@/lib/calculations";
import { formatCurrency } from "@/lib/format";
import { detectWorkInconsistencies, getSeverityCount } from "@/lib/inconsistencies";
import { getDashboardData, getWorkById } from "@/lib/queries";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const params = await searchParams;
  const works = await getDashboardData();

  const workDetails = await Promise.all(works.slice(0, 6).map((work) => getWorkById(work.id)));
  const validWorkDetails = workDetails.filter((work): work is NonNullable<typeof work> => work !== null);
  const summaries = validWorkDetails
    .map((work) => ({
      work,
      summary: summarizeWork(work, work.budget_items, work.cost_compositions),
    }))
    .map((entry) => ({
      ...entry,
      issues: detectWorkInconsistencies(
        entry.work,
        entry.summary.hydratedItems,
        entry.work.cost_compositions,
        entry.work.bid_documents,
      ),
    }));

  const totalWorks = works.length;
  const portfolioSubtotal = summaries.reduce((total, entry) => total + entry.summary.subtotal, 0);
  const portfolioTotal = summaries.reduce((total, entry) => total + entry.summary.total, 0);
  const activeProposals = works.filter((work) => work.status !== "arquivada").length;
  const totalIssues = summaries.reduce((total, entry) => total + entry.issues.length, 0);

  return (
    <div className="space-y-6">
      <MessageBanner type="success" message={params.success} />
      <MessageBanner type="error" message={params.error} />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Obras cadastradas" value={String(totalWorks)} helper="Projetos com historico e memoria de calculo." />
        <StatCard label="Obras ativas" value={String(activeProposals)} helper="Em analise, orcamento ou proposta final." />
        <StatCard label="Subtotal monitorado" value={formatCurrency(portfolioSubtotal)} helper="Soma dos itens orcamentarios." />
        <StatCard label="Total com BDI" value={formatCurrency(portfolioTotal)} helper="Subtotal acrescido do BDI basico." />
        <StatCard label="Alertas abertos" value={String(totalIssues)} helper="Pendencias basicas detectadas automaticamente." />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Obras recentes</CardTitle>
              <CardDescription>Acompanhe as propostas em construcao.</CardDescription>
            </div>
            <Link href="/works" className="rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-secondary-foreground">
              Ver todas
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {summaries.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
                Nenhuma obra cadastrada ainda. Crie a primeira obra para iniciar o fluxo do edital ao preco final.
              </div>
            ) : (
              summaries.map(({ work, summary, issues }) => (
                <Link
                  key={work.id}
                  href={`/works/${work.id}/summary`}
                  className="flex flex-col gap-4 rounded-2xl border p-4 transition hover:bg-muted/40 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{work.name}</p>
                      <Badge variant="secondary">{work.status.replaceAll("_", " ")}</Badge>
                      {issues.length > 0 ? (
                        <Badge variant={getSeverityCount(issues, "high") > 0 ? "outline" : "accent"}>
                          {issues.length} alerta{issues.length > 1 ? "s" : ""}
                        </Badge>
                      ) : (
                        <Badge variant="default">Validada</Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {work.client_agency || "Orgao nao informado"} {work.bid_number ? `• Edital ${work.bid_number}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-6 text-sm">
                    <div>
                      <p className="text-muted-foreground">Subtotal</p>
                      <p className="font-semibold">{formatCurrency(summary.subtotal)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Total</p>
                      <p className="font-semibold">{formatCurrency(summary.total)}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Escopo do MVP</CardTitle>
            <CardDescription>Primeira entrega funcional focada em produtividade do time de orcamento.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            {[
              "Autenticacao por e-mail e senha com Supabase.",
              "CRUD de obras, itens orcamentarios e composicoes de custo.",
              "Calculo de subtotal, BDI basico e classificacao ABC.",
              "Upload simples de PDF do edital para storage.",
            ].map((item) => (
              <div key={item} className="flex items-start gap-3 rounded-2xl bg-muted p-4">
                <Building2 className="mt-0.5 h-4 w-4 text-primary" />
                <span>{item}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
