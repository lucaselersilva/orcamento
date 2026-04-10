import { deleteOfficialReferenceBaseAction, updateOfficialReferenceBaseStatusAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { ReferencesAutoRefresh } from "@/components/references-auto-refresh";
import { ReferenceBaseForm } from "@/components/reference-base-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/format";
import { getOfficialReferencesPageData } from "@/lib/queries";

function getInternalPackageFiles(metadata: Record<string, unknown>) {
  return Array.isArray(metadata.internal_files)
    ? (metadata.internal_files as Array<Record<string, unknown>>)
    : [];
}

export default async function ReferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const [query, data] = await Promise.all([searchParams, getOfficialReferencesPageData()]);
  const hasProcessingBases = data.bases.some((base) => ["queued", "processing"].includes(base.processing_status));

  return (
    <div className="space-y-6">
      <ReferencesAutoRefresh shouldRefresh={hasProcessingBases} />
      <div>
        <h1 className="text-2xl font-semibold">Bases oficiais</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Cadastre e importe referencias como SINAPI, SICRO e bases proprias para reaproveitar composicoes nas obras.
        </p>
      </div>

      <MessageBanner type="success" message={query.success} />
      <MessageBanner type="error" message={query.error} />

      <section className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Bases cadastradas</CardDescription><CardTitle>{data.bases.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Composicoes oficiais</CardDescription><CardTitle>{data.compositions.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Sincronizacoes recentes</CardDescription><CardTitle>{data.syncRuns.length}</CardTitle></CardHeader></Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Nova base oficial</CardTitle>
            <CardDescription>Crie a base e, se quiser, ja importe uma planilha XLSX/XLS/CSV ou um pacote ZIP oficial para catalogar competencia, retificacao e arquivos internos.</CardDescription>
          </CardHeader>
          <CardContent>
            <ReferenceBaseForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Bases importadas</CardTitle>
            <CardDescription>As composicoes ficam separadas da obra e podem ser puxadas para o modulo atual de composicoes quando necessario.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.bases.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhuma base oficial cadastrada ainda.
                </div>
              ) : (
                data.bases.map((base) => (
                  <details key={base.id} className="rounded-2xl border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold">{base.name}</p>
                        <Badge variant="secondary">{base.source_system}</Badge>
                        <Badge variant={base.scope === "system" ? "accent" : "outline"}>
                          {base.scope === "system" ? "Sistema" : "Personalizada"}
                        </Badge>
                        {base.version_label ? <Badge variant="outline">{base.version_label}</Badge> : null}
                        {base.is_active ? <Badge variant="accent">Ativa</Badge> : null}
                        {base.is_published ? <Badge variant="secondary">Publicada</Badge> : null}
                        {base.processing_status === "queued" ? <Badge variant="outline">Na fila</Badge> : null}
                        {base.processing_status === "processing" ? <Badge variant="accent">Processando</Badge> : null}
                        {base.processing_status === "failed" ? <Badge variant="outline">Falhou</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {base.competence ? `Competencia ${base.competence}` : "Competencia nao detectada"}
                        {base.revision_label ? ` • ${base.revision_label}` : ""}
                        {base.source_format ? ` • formato ${base.source_format}` : ""}
                        {base.package_file_name ? ` • pacote ${base.package_file_name}` : ""}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {base.base_date || "Data-base nao informada"} • {base.compositions.length} composicao(oes) • familia {base.family_key}
                      </p>
                    </div>
                  </summary>
                  <div className="border-t p-4">
                    {base.notes ? <p className="mb-4 text-sm text-muted-foreground">{base.notes}</p> : null}
                    {base.processing_message ? (
                      <div className="mb-4 rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">
                        {base.processing_message}
                      </div>
                    ) : null}
                    {base.scope === "custom" ? (
                      <div className="mb-4 space-y-3 rounded-2xl bg-muted/60 p-4">
                        <form action={updateOfficialReferenceBaseStatusAction} className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
                          <input type="hidden" name="base_id" value={base.id} />
                          <div className="space-y-2">
                            <Label htmlFor={`published-${base.id}`}>Publicacao</Label>
                            <select
                              id={`published-${base.id}`}
                              name="is_published"
                              className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              defaultValue={String(base.is_published)}
                            >
                              <option value="false">Rascunho</option>
                              <option value="true">Publicada</option>
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor={`active-${base.id}`}>Ativacao</Label>
                            <select
                              id={`active-${base.id}`}
                              name="is_active"
                              className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              defaultValue={String(base.is_active)}
                            >
                              <option value="false">Inativa</option>
                              <option value="true">Ativa</option>
                            </select>
                          </div>
                          <div className="flex items-end">
                            <SubmitButton pendingLabel="Atualizando...">Salvar status</SubmitButton>
                          </div>
                        </form>
                        <form action={deleteOfficialReferenceBaseAction} className="flex justify-end">
                          <input type="hidden" name="base_id" value={base.id} />
                          <SubmitButton variant="ghost" pendingLabel="Excluindo...">
                            Excluir base
                          </SubmitButton>
                        </form>
                      </div>
                    ) : null}
                    <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                      {getInternalPackageFiles(base.package_metadata).length > 0 ? (
                        <div className="rounded-2xl border bg-muted/40 p-4">
                          <p className="font-medium">Arquivos internos detectados</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {getInternalPackageFiles(base.package_metadata).length} arquivo(s) catalogado(s) no pacote.
                          </p>
                          <div className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-1 text-sm text-muted-foreground">
                            {getInternalPackageFiles(base.package_metadata).slice(0, 20).map((file, index) => (
                              <div key={`${base.id}-internal-${index}`} className="rounded-xl border bg-white px-3 py-2">
                                <p className="font-medium text-foreground">{String(file.path || "-")}</p>
                                <p>
                                  {String(file.type || "arquivo")}
                                  {file.stateCode ? ` • ${String(file.stateCode)}` : ""}
                                  {file.competence ? ` • ${String(file.competence)}` : ""}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {base.compositions.length === 0 ? (
                        <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                          Base criada sem composicoes importadas.
                        </div>
                      ) : (
                        base.compositions.map((composition) => (
                          <div key={composition.id} className="rounded-2xl border p-4">
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-medium">{composition.code} - {composition.name}</p>
                              <p className="text-sm font-semibold">{formatCurrency(composition.unit_price)}</p>
                            </div>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {composition.unit || "un"}{composition.source_sheet ? ` • aba ${composition.source_sheet}` : ""}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </details>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Historico de sincronizacao</CardTitle>
          <CardDescription>Registros das rotinas periodicas que atualizam as bases oficiais do sistema.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.syncRuns.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
              Nenhuma sincronizacao registrada ainda.
            </div>
          ) : (
            data.syncRuns.map((run) => (
              <div key={run.id} className="rounded-2xl border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{run.source_system} • {run.family_key}</p>
                    <p className="text-sm text-muted-foreground">
                      {run.version_label || "versao nao informada"}{run.base_date ? ` • ${run.base_date}` : ""}
                    </p>
                  </div>
                  <Badge variant={run.status === "success" ? "accent" : "outline"}>{run.status}</Badge>
                </div>
                {run.summary ? <p className="mt-2 text-sm text-muted-foreground">{run.summary}</p> : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
