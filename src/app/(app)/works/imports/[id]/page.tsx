import Link from "next/link";
import { notFound } from "next/navigation";
import { createWorkFromImportAction, discardWorkImportAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { WorkRegistrationForm } from "@/components/work-registration-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildWorkDraftFromImport } from "@/lib/work-import-defaults";
import { getOfficialReferenceOptions, getWorkImportById } from "@/lib/queries";

export default async function WorkImportReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [workImport, referenceCatalog] = await Promise.all([getWorkImportById(id), getOfficialReferenceOptions()]);

  if (!workImport) {
    notFound();
  }

  const draft = buildWorkDraftFromImport(workImport);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">Revisar importacao ZIP</h1>
            <Badge variant="accent">{workImport.status.replaceAll("_", " ")}</Badge>
          </div>
          <p className="mt-2 break-all text-sm text-muted-foreground">{workImport.source_file_name}</p>
        </div>
        <Link href="/works" className="text-sm font-semibold text-primary">
          Voltar para obras
        </Link>
      </div>

      <MessageBanner type="success" message={query.success} />
      <MessageBanner type="error" message={query.error} />

      <section className="grid gap-6 2xl:grid-cols-[minmax(0,1.1fr)_380px]">
        <div className="min-w-0 space-y-6">
        <Card className="min-w-0 border-slate-200 shadow-sm">
          <CardHeader className="border-b bg-slate-50/80">
            <CardTitle>Dados sugeridos</CardTitle>
            <CardDescription>Revise os campos detectados antes de criar a obra.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Resumo</p>
                <p className="mt-2 text-sm leading-6 text-foreground">{workImport.extracted_summary || "Sem resumo gerado."}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Referência detectada</p>
                <p className="mt-2 break-words text-sm leading-6 text-foreground">{workImport.extracted_reference || "Nao detectada"}</p>
              </div>
            </div>

            <WorkRegistrationForm
              action={createWorkFromImportAction}
              submitLabel="Criar obra a partir da importacao"
              pendingLabel="Criando obra..."
              work={draft}
              availableBases={referenceCatalog.bases}
              hiddenFields={[{ name: "import_id", value: workImport.id }]}
              collapseAdvanced
            />

            <form action={discardWorkImportAction} className="mt-3">
              <input type="hidden" name="import_id" value={workImport.id} />
              <SubmitButton variant="ghost" pendingLabel="Descartando...">Descartar importacao</SubmitButton>
            </form>
          </CardContent>
        </Card>

        </div>

        <Card className="min-w-0 border-slate-200 shadow-sm 2xl:sticky 2xl:top-6 h-fit">
          <CardHeader className="border-b bg-slate-50/80">
            <CardTitle>Arquivos detectados</CardTitle>
            <CardDescription>{workImport.extracted_summary || "Arquivos encontrados no pacote."}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {workImport.detected_files.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhum arquivo detectado para exibicao.
              </div>
            ) : (
              <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
                {workImport.detected_files.map((file) => (
                  <div key={file.path} className="rounded-2xl border p-4">
                    <div className="flex flex-wrap items-start gap-2">
                      <p className="min-w-0 flex-1 break-all font-medium">{file.path}</p>
                      <span className="shrink-0">
                        <Badge variant={file.source === "nested_zip_entry" ? "accent" : "secondary"}>
                          {file.source === "nested_zip_entry" ? "ZIP interno" : "ZIP"}
                        </Badge>
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{Math.ceil(file.size / 1024)} KB</p>
                    {file.preview ? (
                      <div className="mt-3 rounded-xl bg-muted/60 p-3">
                        <p className="break-words text-sm text-muted-foreground">{file.preview}</p>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
