import { notFound } from "next/navigation";
import {
  deleteBidDocumentAction,
  discardBudgetItemSuggestionAction,
  discardBudgetItemSuggestionsBulkAction,
  extractBudgetItemSuggestionsAction,
  importBudgetItemSuggestionAction,
  importBudgetItemSuggestionsBulkAction,
  importStructuredSpreadsheetAction,
  saveBudgetItemSuggestionAction,
  uploadBidDocumentAction,
} from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { StructuredSpreadsheetMappingForm } from "@/components/structured-spreadsheet-mapping-form";
import { SubmitButton } from "@/components/submit-button";
import { WorkNav } from "@/components/work-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { parseStructuredBidSpreadsheet } from "@/lib/spreadsheet-structured-import";
import { createClient } from "@/lib/supabase/server";
import { getWorkById } from "@/lib/queries";

type SuggestionKind = "item" | "group" | "summary" | "suspect";

function classifySuggestion(suggestion: {
  code: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  reference_source: string | null;
  raw_line: string | null;
}): SuggestionKind {
  const description = suggestion.description.trim();
  const normalized = `${suggestion.raw_line || ""} ${description}`.toLowerCase();
  const code = (suggestion.code || "").trim();

  if (
    /(subtotal|total geral|total\b|resumo|bdi\b|encargos|administracao local|administracao da obra|preco total|valor total)/i.test(
      normalized,
    )
  ) {
    return "summary";
  }

  const looksLikeSimpleHierarchy = /^\d+(?:\.\d+){0,2}$/.test(code);
  const uppercaseRatio =
    description.length > 0
      ? description.replace(/[^A-Z]/g, "").length / Math.max(description.replace(/[^A-Za-z]/g, "").length, 1)
      : 0;
  const isLikelyGroup =
    looksLikeSimpleHierarchy &&
    !suggestion.reference_source &&
    (!suggestion.unit || suggestion.quantity === 1) &&
    (uppercaseRatio > 0.75 || description.length < 90);

  if (isLikelyGroup) {
    return "group";
  }

  if (!suggestion.unit || suggestion.quantity <= 0 || description.length < 8) {
    return "suspect";
  }

  return "item";
}

function suggestionKindLabel(kind: SuggestionKind) {
  switch (kind) {
    case "item":
      return "Item";
    case "group":
      return "Grupo";
    case "summary":
      return "Resumo";
    case "suspect":
      return "Suspeito";
  }
}

function suggestionKindVariant(kind: SuggestionKind): "accent" | "secondary" | "outline" {
  switch (kind) {
    case "item":
      return "accent";
    case "group":
      return "secondary";
    case "summary":
      return "outline";
    case "suspect":
      return "secondary";
  }
}

function getSpreadsheetKind(fileName: string): "xlsx" | "xls" | "csv" | "other" {
  const normalized = fileName.toLowerCase();
  if (normalized.endsWith(".xlsx")) return "xlsx";
  if (normalized.endsWith(".xls")) return "xls";
  if (normalized.endsWith(".csv")) return "csv";
  return "other";
}

function getSpreadsheetPriority(fileName: string) {
  switch (getSpreadsheetKind(fileName)) {
    case "xlsx":
      return 0;
    case "xls":
      return 1;
    case "csv":
      return 2;
    default:
      return 3;
  }
}

function getDocumentLabel(fileName: string) {
  const baseName = fileName.split("/").at(-1) || fileName;
  const kind = getSpreadsheetKind(fileName);
  if (kind === "csv") {
    return `${baseName} • CSV`;
  }
  if (kind === "xlsx" || kind === "xls") {
    return `${baseName} • planilha multiaba`;
  }
  return baseName;
}

export default async function WorkDocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string; ai?: string; filter?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const dismissHref = `/works/${id}/documents${query.ai === "1" ? "?ai=1" : ""}`;
  const work = await getWorkById(id);

  if (!work) {
    notFound();
  }

  const allPendingSuggestions = work.budget_item_suggestions.filter((suggestion) => suggestion.status === "pending_review");
  const importedSuggestions = work.budget_item_suggestions.filter((suggestion) => suggestion.status === "imported");
  const suggestionFilter = (query.filter || "ready") as "all" | "ready" | "missing-unit" | "group" | "summary" | "suspect";
  const pendingSuggestionsWithMeta = allPendingSuggestions.map((suggestion) => ({
    suggestion,
    kind: classifySuggestion(suggestion),
  }));
  const suggestionCounts = pendingSuggestionsWithMeta.reduce(
    (acc, entry) => {
      acc.all += 1;
      if (entry.kind !== "item") {
        acc[entry.kind] += 1;
      }
      if (!entry.suggestion.unit) acc["missing-unit"] += 1;
      if (entry.kind === "item") acc.ready += 1;
      return acc;
    },
    { all: 0, ready: 0, group: 0, summary: 0, suspect: 0, "missing-unit": 0 },
  );
  const pendingSuggestions = pendingSuggestionsWithMeta.filter(({ suggestion, kind }) => {
    switch (suggestionFilter) {
      case "all":
        return true;
      case "ready":
        return kind === "item";
      case "missing-unit":
        return !suggestion.unit;
      case "group":
        return kind === "group";
      case "summary":
        return kind === "summary";
      case "suspect":
        return kind === "suspect";
      default:
        return kind === "item";
    }
  });
  const analyticSpreadsheetDocuments = [...work.bid_documents]
    .filter((document) => {
      const normalizedName = document.file_name.toLowerCase();
      return normalizedName.endsWith(".xlsx") || normalizedName.endsWith(".xls");
    })
    .sort(
      (left, right) =>
        getSpreadsheetPriority(left.file_name) - getSpreadsheetPriority(right.file_name) ||
        left.file_name.localeCompare(right.file_name, "pt-BR"),
    );
  const csvSpreadsheetDocuments = work.bid_documents.filter((document) => document.file_name.toLowerCase().endsWith(".csv"));
  const extractableBidDocuments = work.bid_documents.filter((document) => {
    const normalizedName = document.file_name.toLowerCase();

    return (
      normalizedName.endsWith(".pdf") ||
      normalizedName.endsWith(".xlsx") ||
      normalizedName.endsWith(".xls") ||
      normalizedName.endsWith(".csv")
    );
  });
  const documentMap = new Map(work.bid_documents.map((document) => [document.id, document]));
  const supabase = await createClient();
  const aiAvailable = Boolean(process.env.OPENAI_API_KEY);
  const aiEnabled = aiAvailable && query.ai === "1";
  const filterHref = (filter: string) => `?filter=${filter}${aiEnabled ? "&ai=1" : ""}`;
  const structuredSpreadsheetOptions = await Promise.all(
    analyticSpreadsheetDocuments.map(async (document) => {
      const { data: file } = await supabase.storage.from("bid-documents").download(document.storage_path);
      if (!file) {
        return {
          documentId: document.id,
          fileName: document.file_name,
          fileLabel: getDocumentLabel(document.file_name),
          fileKind: getSpreadsheetKind(document.file_name),
          analyses: [],
          suggestedSheetName: null,
          aiUsage: null,
        };
      }

      const parsed = await parseStructuredBidSpreadsheet(await file.arrayBuffer(), {
        useAI: aiEnabled,
      });
      return {
        documentId: document.id,
        fileName: document.file_name,
        fileLabel: getDocumentLabel(document.file_name),
        fileKind: getSpreadsheetKind(document.file_name),
        analyses: parsed.sheetAnalyses,
        suggestedSheetName: parsed.detectedBudgetSheet,
        aiUsage: parsed.aiUsage,
      };
    }),
  );
  const aiTotalUsage = structuredSpreadsheetOptions.reduce(
    (acc, option) => {
      if (!option.aiUsage) return acc;
      return {
        inputTokens: acc.inputTokens + option.aiUsage.inputTokens,
        outputTokens: acc.outputTokens + option.aiUsage.outputTokens,
        totalTokens: acc.totalTokens + option.aiUsage.totalTokens,
      };
    },
    { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  );

  return (
    <div className="space-y-6">
      <WorkNav
        workId={work.id}
        workName={work.name}
        status={work.status}
        clientAgency={work.client_agency}
        bidNumber={work.bid_number}
        current="documents"
      />

      <MessageBanner type="success" message={query.success} dismissHref={dismissHref} />
      <MessageBanner type="error" message={query.error} dismissHref={dismissHref} />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Documentos anexados</CardDescription>
            <CardTitle>{work.bid_documents.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sugestoes pendentes</CardDescription>
            <CardTitle>{pendingSuggestions.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sugestoes importadas</CardDescription>
            <CardTitle>{importedSuggestions.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Memorias importadas</CardDescription>
            <CardTitle>{work.budget_item_memories.length}</CardTitle>
          </CardHeader>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Upload do edital</CardTitle>
            <CardDescription>
              Envie PDFs e planilhas do edital. Os arquivos ficam centralizados nesta obra para importacoes futuras.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form action={uploadBidDocumentAction} className="space-y-4">
              <input type="hidden" name="work_id" value={work.id} />
              <div className="space-y-2">
                <Label htmlFor="file">Arquivo do edital</Label>
                <Input
                  id="file"
                  name="file"
                  type="file"
                  accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  required
                />
              </div>
              <SubmitButton pendingLabel="Enviando arquivo...">Enviar documento</SubmitButton>
            </form>
            <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
              {work.bid_documents.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhum documento do edital enviado ainda.
                </div>
              ) : (
                work.bid_documents.map((document) => (
                  <div key={document.id} className="rounded-2xl border p-4 text-sm">
                    <p className="break-words font-semibold">{document.file_name}</p>
                    <p className="mt-1 text-muted-foreground">
                      {document.extracted_summary || "Sem resumo extraido."}
                    </p>
                    <form action={deleteBidDocumentAction} className="mt-3">
                      <input type="hidden" name="document_id" value={document.id} />
                      <input type="hidden" name="work_id" value={work.id} />
                      <input type="hidden" name="storage_path" value={document.storage_path} />
                      <SubmitButton variant="ghost" pendingLabel="Removendo...">
                        Remover documento
                      </SubmitButton>
                    </form>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Importar planilha analitica</CardTitle>
              <CardDescription>
                Use quando a planilha tiver uma aba analitica de itens. O sistema compara as abas e sugere a melhor fonte
                antes de importar.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {analyticSpreadsheetDocuments.length === 0 ? (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                    Nenhuma planilha XLSX/XLS multiaba foi encontrada nesta obra para a importacao analitica.
                  </div>
                  {csvSpreadsheetDocuments.length > 0 ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                      Ha {csvSpreadsheetDocuments.length} arquivo(s) CSV anexado(s), mas CSV sempre tera apenas `Sheet1`.
                      Use CSV no fluxo `Extrair de PDF e memorias` ou anexe a planilha original em `.xlsx`/`.xls`.
                    </div>
                  ) : null}
                </div>
              ) : (
                <StructuredSpreadsheetMappingForm
                  workId={work.id}
                  options={structuredSpreadsheetOptions}
                  aiEnabled={aiEnabled}
                  aiAvailable={aiAvailable}
                  aiTotalUsage={aiEnabled && aiTotalUsage.totalTokens > 0 ? aiTotalUsage : null}
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extrair de PDF e memorias</CardTitle>
              <CardDescription>
                Use para PDFs, memorias de calculo ou planilhas menos padronizadas. O sistema gera sugestoes para revisao
                antes de criar os itens.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {extractableBidDocuments.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Envie pelo menos um PDF, XLSX, XLS ou CSV para habilitar a extracao assistida.
                </div>
              ) : (
                <form action={extractBudgetItemSuggestionsAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
                  <input type="hidden" name="work_id" value={work.id} />
                  <div className="space-y-3">
                    <Label>Documentos fonte</Label>
                    <div className="grid max-h-64 gap-3 overflow-y-auto pr-1">
                      {extractableBidDocuments.map((document) => (
                        <label key={document.id} className="flex items-start gap-3 rounded-2xl border bg-white p-3 text-sm">
                          <input type="checkbox" name="document_ids" value={document.id} defaultChecked className="mt-1 h-4 w-4 rounded border" />
                          <div>
                            <p className="break-words font-medium">{document.file_name}</p>
                            <p className="text-muted-foreground">
                              {document.extracted_summary || "Documento pronto para extracao."}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                    Esse fluxo e melhor para documentos ambigous ou multiplas fontes. O sistema tenta reconhecer itens,
                    grupos e quantidades em varios arquivos ao mesmo tempo, mas a revisao continua obrigatoria.
                  </div>
                  <SubmitButton pendingLabel="Extraindo quantitativos...">Gerar sugestoes de itens</SubmitButton>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Revisao das sugestoes</CardTitle>
            <CardDescription>
              Revise primeiro os itens mais confiaveis. Grupos, resumos e linhas suspeitas ficam separados para nao poluir a
              importacao.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {allPendingSuggestions.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhuma sugestao pendente. Execute a extracao em um documento para iniciar a revisao.
              </div>
            ) : (
              <>
                <form id="bulk-suggestion-review-form" className="space-y-4">
                  <input type="hidden" name="work_id" value={work.id} />
                  <div className="flex flex-col gap-3 rounded-2xl border border-dashed bg-muted/30 p-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="font-medium">{allPendingSuggestions.length} sugestao(oes) pendente(s)</p>
                      <p className="text-sm text-muted-foreground">
                        Comece por `Somente importaveis` e deixe grupos, resumos e suspeitos para revisao pontual.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" formAction={importBudgetItemSuggestionsBulkAction}>
                        Importar selecionadas
                      </Button>
                      <Button type="submit" variant="outline" formAction={discardBudgetItemSuggestionsBulkAction}>
                        Descartar selecionadas
                      </Button>
                    </div>
                  </div>
                </form>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                  <a
                    href={filterHref("ready")}
                    className={`rounded-2xl border p-4 ${suggestionFilter === "ready" ? "border-slate-900 bg-slate-900 text-white" : "bg-white"}`}
                  >
                    <p className="text-sm">Somente importaveis</p>
                    <p className="mt-1 text-2xl font-semibold">{suggestionCounts.ready}</p>
                  </a>
                  <a
                    href={filterHref("missing-unit")}
                    className={`rounded-2xl border p-4 ${suggestionFilter === "missing-unit" ? "border-slate-900 bg-slate-900 text-white" : "bg-white"}`}
                  >
                    <p className="text-sm">Sem unidade</p>
                    <p className="mt-1 text-2xl font-semibold">{suggestionCounts["missing-unit"]}</p>
                  </a>
                  <a
                    href={filterHref("group")}
                    className={`rounded-2xl border p-4 ${suggestionFilter === "group" ? "border-slate-900 bg-slate-900 text-white" : "bg-white"}`}
                  >
                    <p className="text-sm">Grupos</p>
                    <p className="mt-1 text-2xl font-semibold">{suggestionCounts.group}</p>
                  </a>
                  <a
                    href={filterHref("suspect")}
                    className={`rounded-2xl border p-4 ${suggestionFilter === "suspect" ? "border-slate-900 bg-slate-900 text-white" : "bg-white"}`}
                  >
                    <p className="text-sm">Suspeitos</p>
                    <p className="mt-1 text-2xl font-semibold">{suggestionCounts.suspect}</p>
                  </a>
                  <a
                    href={filterHref("all")}
                    className={`rounded-2xl border p-4 ${suggestionFilter === "all" ? "border-slate-900 bg-slate-900 text-white" : "bg-white"}`}
                  >
                    <p className="text-sm">Ver tudo</p>
                    <p className="mt-1 text-2xl font-semibold">{suggestionCounts.all}</p>
                  </a>
                </div>

                <div className="rounded-2xl border bg-slate-50 p-3 text-sm text-muted-foreground">
                  {suggestionFilter === "ready"
                    ? "Mostrando apenas linhas com maior chance de virarem item orcamentario."
                    : suggestionFilter === "missing-unit"
                      ? "Mostrando linhas que precisam de unidade antes da importacao."
                      : suggestionFilter === "group"
                        ? "Mostrando blocos e titulos de agrupamento. Eles nao devem ser importados como item final sem revisao."
                        : suggestionFilter === "summary"
                          ? "Mostrando linhas de resumo e totais detectados."
                          : suggestionFilter === "suspect"
                            ? "Mostrando linhas incompletas ou com baixa confianca."
                            : "Mostrando todas as sugestoes extraidas, incluindo grupos e linhas suspeitas."}
                </div>

                <div className="max-h-[52rem] space-y-3 overflow-y-auto pr-1">
                  {pendingSuggestions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                      Nenhuma sugestao encontrada para este filtro.
                    </div>
                  ) : pendingSuggestions.map(({ suggestion, kind }) => (
                    <form key={suggestion.id} action={saveBudgetItemSuggestionAction} className="rounded-2xl border bg-white p-4 shadow-sm">
                      <input type="hidden" name="work_id" value={work.id} />
                      <input type="hidden" name="suggestion_id" value={suggestion.id} />
                      <details>
                        <summary className="list-none cursor-pointer">
                          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                            <div className="flex items-start gap-3 min-w-0">
                              <input
                                type="checkbox"
                                name="suggestion_ids"
                                value={suggestion.id}
                                form="bulk-suggestion-review-form"
                                defaultChecked={kind === "item"}
                                className="mt-1 h-4 w-4 rounded border"
                              />
                              <div className="min-w-0 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant={suggestionKindVariant(kind)}>{suggestionKindLabel(kind)}</Badge>
                                  {suggestion.code ? <Badge variant="secondary">{suggestion.code}</Badge> : null}
                                  <Badge variant="outline">Pendente</Badge>
                                  {suggestion.reference_source ? <Badge variant="outline">{suggestion.reference_source}</Badge> : null}
                                  {!suggestion.unit ? <Badge variant="secondary">Sem unidade</Badge> : null}
                                </div>
                                <p className="line-clamp-2 font-semibold leading-snug">{suggestion.description}</p>
                                <div className="grid gap-2 text-sm text-muted-foreground md:grid-cols-4">
                                  <span>
                                    <span className="font-medium text-foreground">Qtd.</span> {formatNumber(suggestion.quantity)}
                                  </span>
                                  <span>
                                    <span className="font-medium text-foreground">Un.</span> {suggestion.unit || "--"}
                                  </span>
                                  <span>
                                    <span className="font-medium text-foreground">Fonte</span> {suggestion.reference_source || "--"}
                                  </span>
                                  {suggestion.source_document_id ? (
                                    <span className="truncate">
                                      <span className="font-medium text-foreground">Arquivo</span>{" "}
                                      {documentMap.get(suggestion.source_document_id)?.file_name || "Documento"}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                              {kind === "item" ? (
                                <Button type="submit" formAction={importBudgetItemSuggestionAction}>
                                  Importar
                                </Button>
                              ) : (
                                <Button type="button" variant="outline">
                                  Revisar antes de importar
                                </Button>
                              )}
                              <Button type="submit" variant="ghost" formAction={discardBudgetItemSuggestionAction}>
                                Descartar
                              </Button>
                            </div>
                          </div>
                        </summary>

                        <div className="mt-4 space-y-4 border-t pt-4">
                          {suggestion.raw_line ? (
                            <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                              <span className="font-medium text-foreground">Linha original:</span> {suggestion.raw_line}
                            </div>
                          ) : null}

                          <div className="grid gap-3 md:grid-cols-[0.8fr_2fr_0.8fr_0.8fr]">
                            <div className="space-y-2">
                              <Label htmlFor={`suggestion-code-${suggestion.id}`}>Codigo</Label>
                              <Input
                                id={`suggestion-code-${suggestion.id}`}
                                name="code"
                                defaultValue={suggestion.code || ""}
                                placeholder="Opcional"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor={`suggestion-description-${suggestion.id}`}>Descricao</Label>
                              <Input
                                id={`suggestion-description-${suggestion.id}`}
                                name="description"
                                defaultValue={suggestion.description}
                                required
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor={`suggestion-unit-${suggestion.id}`}>Unidade</Label>
                              <Input
                                id={`suggestion-unit-${suggestion.id}`}
                                name="unit"
                                defaultValue={suggestion.unit || ""}
                                placeholder="un"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor={`suggestion-quantity-${suggestion.id}`}>Quantidade</Label>
                              <Input
                                id={`suggestion-quantity-${suggestion.id}`}
                                name="quantity"
                                type="number"
                                step="0.0001"
                                min="0.0001"
                                defaultValue={String(suggestion.quantity)}
                                required
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <SubmitButton pendingLabel="Salvando...">Salvar ajustes</SubmitButton>
                          </div>
                        </div>
                      </details>
                    </form>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Memorias de calculo importadas</CardTitle>
            <CardDescription>
              As abas numeradas da planilha entram aqui como memoria tecnica vinculada ao item, sem forcar conversao em composicao de custo quando a origem nao traz insumos detalhados.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {work.budget_item_memories.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhuma memoria de calculo importada ainda.
              </div>
            ) : (
              <div className="max-h-[44rem] space-y-3 overflow-y-auto pr-1">
                {work.budget_item_memories.map((memory) => (
                  <div key={memory.id} className="rounded-2xl border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold">
                        {memory.item_code} - {memory.item_description || "Memoria importada"}
                      </p>
                      <Badge variant={memory.linked_budget_item_id ? "accent" : "secondary"}>
                        {memory.linked_budget_item_id ? "Vinculada" : "Sem item"}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Aba {memory.source_sheet}
                      {memory.quantity !== null ? ` • qtd. ${formatNumber(memory.quantity)}` : ""}
                      {memory.item_unit ? ` • ${memory.item_unit}` : ""}
                    </p>
                    {memory.calculation_summary ? (
                      <p className="mt-2 text-sm text-muted-foreground">{memory.calculation_summary}</p>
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
