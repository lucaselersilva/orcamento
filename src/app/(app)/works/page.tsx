import Link from "next/link";
import { createWorkAction, createWorkImportAction, deleteWorkAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { WorkRegistrationForm } from "@/components/work-registration-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { summarizeWork } from "@/lib/calculations";
import { formatCurrency } from "@/lib/format";
import { getDashboardData, getOfficialReferenceOptions, getWorkById, getWorkImports } from "@/lib/queries";

export default async function WorksPage({
  searchParams,
}: {
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const params = await searchParams;
  const works = await getDashboardData();
  const imports = await getWorkImports();
  const referenceCatalog = await getOfficialReferenceOptions();
  const details = await Promise.all(works.map((work) => getWorkById(work.id)));
  const validDetails = details.filter((work): work is NonNullable<typeof work> => work !== null);
  const pendingImports = imports.filter((item) => item.status === "pending_review");

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
      <div className="space-y-6">
        <MessageBanner type="success" message={params.success} />
        <MessageBanner type="error" message={params.error} />

        <Card>
          <CardHeader>
            <CardTitle>Nova obra</CardTitle>
            <CardDescription>Cadastre o orcamento da obra com dados principais, cliente, referencias e configuracoes gerais.</CardDescription>
          </CardHeader>
          <CardContent>
            <WorkRegistrationForm
              action={createWorkAction}
              submitLabel="Criar obra"
              pendingLabel="Criando obra..."
              availableBases={referenceCatalog.bases}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Importar por ZIP</CardTitle>
            <CardDescription>Envie um pacote de licitacao para detectar dados basicos e revisar antes de criar a obra.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createWorkImportAction} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="zip-file">Arquivo ZIP</Label>
                <Input id="zip-file" name="file" type="file" accept=".zip,application/zip" required />
              </div>
              <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                O sistema faz uma leitura heuristica do pacote, sugere os campos basicos e abre uma revisao manual antes da criacao da obra.
              </div>
              <SubmitButton pendingLabel="Processando ZIP...">Importar ZIP</SubmitButton>
            </form>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Importacoes em revisao</CardTitle>
          <CardDescription>Revise os dados extraidos do ZIP antes de transformar em obra.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {pendingImports.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
              Nenhuma importacao pendente de revisao.
            </div>
          ) : (
            pendingImports.map((item) => (
              <div key={item.id} className="rounded-2xl border p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{item.extracted_name || item.source_file_name}</h3>
                      <Badge variant="accent">Revisao pendente</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{item.extracted_summary || "Importacao realizada."}</p>
                    <p className="text-sm text-muted-foreground">
                      {item.extracted_client_agency || "Orgao nao detectado"}
                      {item.extracted_bid_number ? ` | ${item.extracted_bid_number}` : ""}
                    </p>
                  </div>
                  <Link
                    href={`/works/imports/${item.id}`}
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground"
                  >
                    Revisar importacao
                  </Link>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Carteira de obras</CardTitle>
          <CardDescription>Entre em uma obra para editar itens, composicoes, BDI e documentos.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {details.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
              Nenhuma obra cadastrada no momento.
            </div>
          ) : (
            validDetails.map((work) => {
              const summary = summarizeWork(work, work.budget_items, work.cost_compositions);
              return (
                <div key={work.id} className="rounded-2xl border p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold">{work.name}</h3>
                        <Badge variant="secondary">{work.status.replaceAll("_", " ")}</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {work.client_agency || "Orgao nao informado"} {work.bid_number ? `• ${work.bid_number}` : ""}
                      </p>
                      <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                        <p>Subtotal: {formatCurrency(summary.subtotal)}</p>
                        <p>Total com BDI: {formatCurrency(summary.total)}</p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <Link
                        href={`/works/${work.id}/summary`}
                        className="inline-flex h-10 items-center justify-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground"
                      >
                        Abrir obra
                      </Link>
                      <form action={deleteWorkAction}>
                        <input type="hidden" name="work_id" value={work.id} />
                        <button className="inline-flex h-10 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-destructive-foreground">
                          Excluir
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
