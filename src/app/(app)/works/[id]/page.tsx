import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  addCompositionInputAction,
  createCompositionAction,
  discardBudgetItemSuggestionAction,
  discardBudgetItemSuggestionsBulkAction,
  deleteBidDocumentAction,
  deleteCompositionAction,
  deleteCompositionInputAction,
  deleteBudgetItemAction,
  deleteSupplierQuoteAction,
  extractBudgetItemSuggestionsAction,
  importStructuredSpreadsheetAction,
  importBudgetItemSuggestionAction,
  importBudgetItemSuggestionsBulkAction,
  saveBudgetItemSuggestionAction,
  saveSupplierQuoteAction,
  saveBudgetItemAction,
  updateWorkAction,
  uploadBidDocumentAction,
} from "@/app/actions";
import { InconsistencyList } from "@/components/inconsistency-list";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { calculateCompositionTotal, summarizeWork } from "@/lib/calculations";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { detectWorkInconsistencies } from "@/lib/inconsistencies";
import { getWorkById } from "@/lib/queries";

const statuses = [
  { value: "em_analise", label: "Em analise" },
  { value: "em_orcamento", label: "Em orcamento" },
  { value: "proposta_final", label: "Proposta final" },
  { value: "arquivada", label: "Arquivada" },
];

export default async function WorkDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const { id: workIdRedirect } = await params;
  redirect(`/works/${workIdRedirect}/summary`);

  const [{ id }, query] = await Promise.all([params, searchParams]);
  const work = (await getWorkById(id))!;

  if (!work) {
    notFound();
  }

  const summary = summarizeWork(work, work.budget_items, work.cost_compositions);
  const issues = detectWorkInconsistencies(work, summary.hydratedItems, work.cost_compositions, work.bid_documents);
  const supplierMap = new Map(work.suppliers.map((supplier) => [supplier.id, supplier]));
  const quoteCountBySupplier = new Map(
    work.suppliers.map((supplier) => [
      supplier.id,
      work.supplier_quotes.filter((quote) => quote.supplier_id === supplier.id).length,
    ]),
  );
  const quoteStatsByItem = new Map(
    summary.hydratedItems.map((item) => {
      const quotes = work.supplier_quotes.filter((quote) => quote.budget_item_id === item.id);
      const minPrice = quotes.length ? Math.min(...quotes.map((quote) => Number(quote.unit_price))) : null;
      const avgPrice = quotes.length
        ? quotes.reduce((total, quote) => total + Number(quote.unit_price), 0) / quotes.length
        : null;

      return [item.id, { quotes, count: quotes.length, minPrice, avgPrice }] as const;
    }),
  );
  const pendingSuggestions = work.budget_item_suggestions.filter((suggestion) => suggestion.status === "pending_review");
  const importedSuggestions = work.budget_item_suggestions.filter((suggestion) => suggestion.status === "imported");
  const totalQuotes = work.supplier_quotes.length;
  const quotedItemsCount = new Set(work.supplier_quotes.map((quote) => quote.budget_item_id).filter(Boolean)).size;
  const itemsWithoutQuotesCount = Math.max(0, summary.hydratedItems.length - quotedItemsCount);
  const documentMap = new Map(work.bid_documents.map((document) => [document.id, document]));
  const spreadsheetDocuments = work.bid_documents.filter((document) => {
    const normalizedName = document.file_name.toLowerCase();
    return normalizedName.endsWith(".xlsx") || normalizedName.endsWith(".xls") || normalizedName.endsWith(".csv");
  });
  const extractableBidDocuments = work.bid_documents.filter((document) => {
    const normalizedName = document.file_name.toLowerCase();

    return (
      normalizedName.endsWith(".pdf") ||
      normalizedName.endsWith(".xlsx") ||
      normalizedName.endsWith(".xls") ||
      normalizedName.endsWith(".csv")
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{work.name}</h1>
            <Badge variant="secondary">{work.status.replaceAll("_", " ")}</Badge>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {work.client_agency || "Orgao nao informado"} {work.bid_number ? `• ${work.bid_number}` : ""}
          </p>
        </div>
        <Link href="/works" className="text-sm font-semibold text-primary">
          Voltar para obras
        </Link>
      </div>

      <MessageBanner type="success" message={query.success} />
      <MessageBanner type="error" message={query.error} />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Subtotal</CardDescription><CardTitle>{formatCurrency(summary.subtotal)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>BDI basico</CardDescription><CardTitle>{formatPercent(summary.bdiPercentage)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Valor do BDI</CardDescription><CardTitle>{formatCurrency(summary.bdiAmount)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total final</CardDescription><CardTitle>{formatCurrency(summary.total)}</CardTitle></CardHeader></Card>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Base de fornecedores</CardDescription><CardTitle>{work.suppliers.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Cotacoes lancadas</CardDescription><CardTitle>{totalQuotes}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Itens sem cotacao</CardDescription><CardTitle>{itemsWithoutQuotesCount}</CardTitle></CardHeader></Card>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Sugestoes pendentes</CardDescription><CardTitle>{pendingSuggestions.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Sugestoes importadas</CardDescription><CardTitle>{importedSuggestions.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Memorias importadas</CardDescription><CardTitle>{work.budget_item_memories.length}</CardTitle></CardHeader></Card>
      </section>

      <InconsistencyList issues={issues} />

      <section className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Dados da obra</CardTitle>
            <CardDescription>Atualize o cabecalho do edital e os percentuais do BDI.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={updateWorkAction} className="grid gap-4">
              <input type="hidden" name="work_id" value={work.id} />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="name">Nome da obra</Label><Input id="name" name="name" defaultValue={work.name} required /></div>
                <div className="space-y-2"><Label htmlFor="client_agency">Orgao</Label><Input id="client_agency" name="client_agency" defaultValue={work.client_agency || ""} /></div>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2"><Label htmlFor="bid_number">Numero do edital</Label><Input id="bid_number" name="bid_number" defaultValue={work.bid_number || ""} /></div>
                <div className="space-y-2"><Label htmlFor="base_date">Data base</Label><Input id="base_date" name="base_date" type="date" defaultValue={work.base_date || ""} /></div>
                <div className="space-y-2">
                  <Label htmlFor="status">Status</Label>
                  <select id="status" name="status" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={work.status}>
                    {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-2"><Label htmlFor="indirect_cost_pct">Custos indiretos %</Label><Input id="indirect_cost_pct" name="indirect_cost_pct" type="number" step="0.01" defaultValue={String(work.indirect_cost_pct)} /></div>
                <div className="space-y-2"><Label htmlFor="risk_pct">Risco %</Label><Input id="risk_pct" name="risk_pct" type="number" step="0.01" defaultValue={String(work.risk_pct)} /></div>
                <div className="space-y-2"><Label htmlFor="taxes_pct">Tributos %</Label><Input id="taxes_pct" name="taxes_pct" type="number" step="0.01" defaultValue={String(work.taxes_pct)} /></div>
                <div className="space-y-2"><Label htmlFor="profit_pct">Lucro %</Label><Input id="profit_pct" name="profit_pct" type="number" step="0.01" defaultValue={String(work.profit_pct)} /></div>
              </div>
              <div className="space-y-2"><Label htmlFor="description">Descricao</Label><Textarea id="description" name="description" defaultValue={work.description || ""} /></div>
              <SubmitButton pendingLabel="Atualizando...">Salvar obra</SubmitButton>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Upload do edital</CardTitle>
            <CardDescription>Envie PDFs e planilhas do edital. A leitura assistida usa PDFs por enquanto, mas os demais arquivos ja ficam centralizados na obra.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form action={uploadBidDocumentAction} className="space-y-4">
              <input type="hidden" name="work_id" value={work.id} />
              <div className="space-y-2"><Label htmlFor="file">Arquivo do edital</Label><Input id="file" name="file" type="file" accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" required /></div>
              <SubmitButton pendingLabel="Enviando arquivo...">Enviar documento</SubmitButton>
            </form>
            <div className="space-y-3">
              {work.bid_documents.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Nenhum documento do edital enviado ainda.</div>
              ) : (
                work.bid_documents.map((document) => (
                  <div key={document.id} className="rounded-2xl border p-4 text-sm">
                    <p className="font-semibold">{document.file_name}</p>
                    <p className="mt-1 text-muted-foreground">{document.extracted_summary || "Sem resumo extraido."}</p>
                    <form action={deleteBidDocumentAction} className="mt-3">
                      <input type="hidden" name="document_id" value={document.id} />
                      <input type="hidden" name="work_id" value={work.id} />
                      <input type="hidden" name="storage_path" value={document.storage_path} />
                      <SubmitButton variant="ghost" pendingLabel="Removendo...">Remover PDF</SubmitButton>
                    </form>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <CardHeader>
            <CardTitle>Importacao estruturada da planilha</CardTitle>
            <CardDescription>Use uma planilha XLSX/XLS/CSV para trazer o orcamento principal para itens, aplicar BDI na obra e vincular memorias de calculo por codigo.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {spreadsheetDocuments.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Envie pelo menos uma planilha para habilitar a importacao estruturada.
              </div>
            ) : (
              <form action={importStructuredSpreadsheetAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
                <input type="hidden" name="work_id" value={work.id} />
                <div className="space-y-2">
                  <Label htmlFor="structured-document-id">Planilha fonte</Label>
                  <select
                    id="structured-document-id"
                    name="document_id"
                    className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    defaultValue={spreadsheetDocuments[0]?.id ?? ""}
                  >
                    {spreadsheetDocuments.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.file_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                  Importa o orcamento da aba principal para a planilha orcamentaria, tenta aplicar o BDI detalhado na obra e guarda abas numeradas como memorias vinculadas ao item quando houver codigo correspondente.
                </div>
                <SubmitButton pendingLabel="Importando planilha...">Importar planilha estruturada</SubmitButton>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Extracao assistida de quantitativos</CardTitle>
            <CardDescription>Escolha PDFs ou planilhas do edital para tentar identificar itens, unidade e quantidade automaticamente.</CardDescription>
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
                  <div className="grid gap-3">
                    {extractableBidDocuments.map((document) => (
                      <label key={document.id} className="flex items-start gap-3 rounded-2xl border bg-white p-3 text-sm">
                        <input type="checkbox" name="document_ids" value={document.id} defaultChecked className="mt-1 h-4 w-4 rounded border" />
                        <div>
                          <p className="font-medium">{document.file_name}</p>
                          <p className="text-muted-foreground">{document.extracted_summary || "PDF pronto para extracao."}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                  O sistema tenta reconhecer linhas com codigo, descricao, unidade e quantidade em varios arquivos ao mesmo tempo. PDFs usam texto e OCR; planilhas usam leitura direta das abas.
                </div>
                <SubmitButton pendingLabel="Extraindo quantitativos...">Extrair sugestoes</SubmitButton>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Revisao das sugestoes</CardTitle>
            <CardDescription>Ajuste descricao, unidade, quantidade e codigo antes de importar. O lote continua disponivel para ganhar velocidade.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {pendingSuggestions.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhuma sugestao pendente. Execute a extracao em um PDF para iniciar a revisao.
              </div>
            ) : (
              <>
                <form id="bulk-suggestion-review-form" className="space-y-4">
                <input type="hidden" name="work_id" value={work.id} />
                <div className="flex flex-col gap-3 rounded-2xl border border-dashed p-4 md:flex-row md:items-center md:justify-between">
                  <p className="text-sm text-muted-foreground">
                    {pendingSuggestions.length} sugestao(oes) pendente(s). Marque as linhas que deseja tratar em conjunto.
                  </p>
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
                <div className="max-h-[40rem] space-y-3 overflow-y-auto pr-1">
                {pendingSuggestions.map((suggestion) => (
                  <form key={suggestion.id} action={saveBudgetItemSuggestionAction} className="rounded-2xl border p-3">
                    <input type="hidden" name="work_id" value={work.id} />
                    <input type="hidden" name="suggestion_id" value={suggestion.id} />
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          name="suggestion_ids"
                          value={suggestion.id}
                          form="bulk-suggestion-review-form"
                          className="mt-1 h-4 w-4 rounded border"
                        />
                        <div className="space-y-3">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold leading-snug">{suggestion.description}</p>
                            <Badge variant="accent">Pendente</Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                        {formatNumber(suggestion.quantity)} {suggestion.unit || "un"}
                        {suggestion.source_document_id ? ` • ${documentMap.get(suggestion.source_document_id)?.file_name || "Documento"}` : ""}
                      </p>
                          {suggestion.raw_line ? <p className="text-sm text-muted-foreground">Linha original: {suggestion.raw_line}</p> : null}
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
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <SubmitButton pendingLabel="Salvando...">Salvar ajustes</SubmitButton>
                        <Button type="submit" formAction={importBudgetItemSuggestionAction}>
                          Importar
                        </Button>
                        <Button type="submit" variant="ghost" formAction={discardBudgetItemSuggestionAction}>
                          Descartar
                        </Button>
                      </div>
                    </div>
                  </form>
                ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Memorias de calculo importadas</CardTitle>
          <CardDescription>As abas numeradas da planilha entram aqui como memoria tecnica vinculada ao item, sem forcar conversao em composicao de custo quando a origem nao traz insumos detalhados.</CardDescription>
        </CardHeader>
        <CardContent>
          {work.budget_item_memories.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
              Nenhuma memoria de calculo importada ainda.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {work.budget_item_memories.map((memory) => (
                <div key={memory.id} className="rounded-2xl border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold">{memory.item_code} - {memory.item_description || "Memoria importada"}</p>
                    <Badge variant={memory.linked_budget_item_id ? "accent" : "secondary"}>
                      {memory.linked_budget_item_id ? "Vinculada" : "Sem item"}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Aba {memory.source_sheet}
                    {memory.quantity !== null ? ` â€¢ qtd. ${formatNumber(memory.quantity)}` : ""}
                    {memory.item_unit ? ` â€¢ ${memory.item_unit}` : ""}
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

      <Card>
        <CardHeader>
          <CardTitle>Itens orcamentarios</CardTitle>
          <CardDescription>CRUD inicial da planilha hierarquica e composicoes vinculadas.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form action={saveBudgetItemAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
            <input type="hidden" name="work_id" value={work.id} />
            <div className="grid gap-4 md:grid-cols-6">
              <div className="space-y-2"><Label htmlFor="code">Codigo</Label><Input id="code" name="code" placeholder="1.1.1" /></div>
              <div className="space-y-2 md:col-span-2"><Label htmlFor="description">Descricao</Label><Input id="description" name="description" placeholder="Escavacao mecanizada" required /></div>
              <div className="space-y-2"><Label htmlFor="unit">Unidade</Label><Input id="unit" name="unit" placeholder="m3" /></div>
              <div className="space-y-2"><Label htmlFor="quantity">Quantidade</Label><Input id="quantity" name="quantity" type="number" step="0.0001" defaultValue="0" required /></div>
              <div className="space-y-2"><Label htmlFor="unit_price">Preco unitario</Label><Input id="unit_price" name="unit_price" type="number" step="0.0001" defaultValue="0" required /></div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="parent_id">Item pai</Label>
                <select id="parent_id" name="parent_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue="">
                  <option value="">Sem pai</option>
                  {work.budget_items.map((item) => <option key={item.id} value={item.id}>{item.code ? `${item.code} - ` : ""}{item.description}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="composition_id">Composicao vinculada</Label>
                <select id="composition_id" name="composition_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue="">
                  <option value="">Preco manual</option>
                  {work.cost_compositions.map((composition) => <option key={composition.id} value={composition.id}>{composition.code ? `${composition.code} - ` : ""}{composition.name}</option>)}
                </select>
              </div>
              <div className="flex items-end"><SubmitButton pendingLabel="Salvando item...">Adicionar item</SubmitButton></div>
            </div>
            <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
              Use uma destas estrategias por item:
              <br />
              1. informar preco manual maior que zero
              <br />
              2. vincular uma composicao e deixar o preco manual zerado
            </div>
          </form>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Codigo</TableHead>
                <TableHead>Descricao</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Qtd.</TableHead>
                <TableHead>Unitario</TableHead>
                <TableHead>Subtotal</TableHead>
                <TableHead>ABC</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.hydratedItems.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhum item orcamentario cadastrado.</TableCell></TableRow>
              ) : (
                summary.hydratedItems.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>{item.code || "-"}</TableCell>
                    <TableCell><div><p className="font-medium">{item.description}</p>{item.parent_id ? <p className="text-xs text-muted-foreground">Item vinculado a outro nivel</p> : null}</div></TableCell>
                    <TableCell>
                      <Badge variant={item.composition_id ? "accent" : "secondary"}>
                        {item.composition_id ? "Composicao" : "Manual"}
                      </Badge>
                    </TableCell>
                    <TableCell>{formatNumber(item.quantity)}</TableCell>
                    <TableCell>{formatCurrency(item.resolved_unit_price)}</TableCell>
                    <TableCell>{formatCurrency(item.subtotal)}</TableCell>
                    <TableCell><Badge variant={item.abc_class === "A" ? "default" : item.abc_class === "B" ? "accent" : "secondary"}>{item.abc_class}</Badge></TableCell>
                    <TableCell>
                      <form action={deleteBudgetItemAction}>
                        <input type="hidden" name="item_id" value={item.id} />
                        <input type="hidden" name="work_id" value={work.id} />
                        <SubmitButton variant="ghost" pendingLabel="...">Excluir</SubmitButton>
                      </form>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          {summary.hydratedItems.length > 0 ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold">Editar itens existentes</h3>
                <p className="text-sm text-muted-foreground">Abra apenas o item que quiser ajustar para evitar poluicao visual na planilha.</p>
              </div>
              {summary.hydratedItems.map((item) => (
                <details key={`edit-${item.id}`} className="rounded-2xl border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4">
                    <div>
                      <p className="font-medium">{item.code ? `${item.code} - ` : ""}{item.description}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatNumber(item.quantity)} {item.unit || "un"} • {item.composition_id ? "Composicao vinculada" : "Preco manual"}
                      </p>
                    </div>
                    <Badge variant="outline">Editar item</Badge>
                  </summary>
                  <form action={saveBudgetItemAction} className="grid gap-4 border-t px-4 pb-4 pt-4">
                    <input type="hidden" name="work_id" value={work.id} />
                    <input type="hidden" name="item_id" value={item.id} />
                    <div className="grid gap-4 md:grid-cols-6">
                      <div className="space-y-2"><Label htmlFor={`code-edit-${item.id}`}>Codigo</Label><Input id={`code-edit-${item.id}`} name="code" defaultValue={item.code || ""} /></div>
                      <div className="space-y-2 md:col-span-2"><Label htmlFor={`description-edit-${item.id}`}>Descricao</Label><Input id={`description-edit-${item.id}`} name="description" defaultValue={item.description} required /></div>
                      <div className="space-y-2"><Label htmlFor={`unit-edit-${item.id}`}>Unidade</Label><Input id={`unit-edit-${item.id}`} name="unit" defaultValue={item.unit || ""} /></div>
                      <div className="space-y-2"><Label htmlFor={`quantity-edit-${item.id}`}>Quantidade</Label><Input id={`quantity-edit-${item.id}`} name="quantity" type="number" step="0.0001" defaultValue={String(item.quantity)} required /></div>
                      <div className="space-y-2"><Label htmlFor={`unit-price-edit-${item.id}`}>Preco manual</Label><Input id={`unit-price-edit-${item.id}`} name="unit_price" type="number" step="0.0001" defaultValue={String(item.unit_price)} required /></div>
                    </div>
                    <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
                      <div className="space-y-2">
                        <Label htmlFor={`parent-edit-${item.id}`}>Item pai</Label>
                        <select id={`parent-edit-${item.id}`} name="parent_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={item.parent_id || ""}>
                          <option value="">Sem pai</option>
                          {work.budget_items.filter((candidate) => candidate.id !== item.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.code ? `${candidate.code} - ` : ""}{candidate.description}</option>)}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor={`composition-edit-${item.id}`}>Composicao</Label>
                        <select id={`composition-edit-${item.id}`} name="composition_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={item.composition_id || ""}>
                          <option value="">Preco manual</option>
                          {work.cost_compositions.map((composition) => <option key={composition.id} value={composition.id}>{composition.code ? `${composition.code} - ` : ""}{composition.name}</option>)}
                        </select>
                      </div>
                      <div className="flex items-end"><SubmitButton pendingLabel="Salvando...">Atualizar item</SubmitButton></div>
                    </div>
                  </form>
                </details>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <section className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <CardHeader>
            <CardTitle>Base de fornecedores</CardTitle>
            <CardDescription>Fornecedores agora sao reutilizaveis entre obras. O cadastro completo fica em uma area propria.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="rounded-2xl border border-dashed p-4">
              <p className="text-sm text-muted-foreground">
                Use a base global para manter fornecedores organizados e reaproveitar contatos em multiplas licitacoes.
              </p>
              <Link href="/suppliers" className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground">
                Abrir base de fornecedores
              </Link>
            </div>

            <div className="space-y-4">
              {work.suppliers.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Nenhum fornecedor cadastrado na base ainda.</div>
              ) : (
                work.suppliers.map((supplier) => (
                  <div key={supplier.id} className="rounded-2xl border p-4">
                    <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div>
                        <p className="font-semibold">{supplier.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {supplier.contact_name || "Contato nao informado"}
                          {supplier.email ? ` • ${supplier.email}` : ""}
                          {supplier.phone ? ` • ${supplier.phone}` : ""}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {quoteCountBySupplier.get(supplier.id) ?? 0} cotacao(oes) nesta obra
                        </p>
                      </div>
                      <Badge variant="outline">Base global</Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cotacoes por item</CardTitle>
            <CardDescription>Use a base global de fornecedores para registrar referencias de mercado por item.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <form action={saveSupplierQuoteAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
              <input type="hidden" name="work_id" value={work.id} />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="quote_item">Item orcamentario</Label>
                  <select id="quote_item" name="budget_item_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue="">
                    <option value="" disabled>Selecione um item</option>
                    {summary.hydratedItems.map((item) => <option key={item.id} value={item.id}>{item.code ? `${item.code} - ` : ""}{item.description}</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quote_supplier">Fornecedor</Label>
                  <select id="quote_supplier" name="supplier_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue="">
                    <option value="" disabled>Selecione um fornecedor</option>
                    {work.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-[1.4fr_0.8fr_0.8fr]">
                <div className="space-y-2"><Label htmlFor="quote_description">Descricao</Label><Input id="quote_description" name="description" placeholder="Cotacao recebida por e-mail em 08/04" required /></div>
                <div className="space-y-2"><Label htmlFor="quote_price">Preco unitario</Label><Input id="quote_price" name="unit_price" type="number" step="0.0001" min="0.0001" required /></div>
                <div className="space-y-2"><Label htmlFor="quote_lead_time">Prazo (dias)</Label><Input id="quote_lead_time" name="lead_time_days" type="number" min="0" step="1" /></div>
              </div>
              <SubmitButton pendingLabel="Salvando cotacao...">Adicionar cotacao</SubmitButton>
            </form>

            <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
              Cobertura atual: {quotedItemsCount} de {summary.hydratedItems.length} item(ns) com pelo menos uma cotacao registrada.
            </div>

            <div className="space-y-4">
              {summary.hydratedItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Cadastre itens orcamentarios antes de lancar cotacoes.</div>
              ) : (
                summary.hydratedItems.map((item) => {
                  const stats = quoteStatsByItem.get(item.id);

                  return (
                    <div key={`quotes-${item.id}`} className="rounded-2xl border p-4">
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div>
                          <p className="font-semibold">{item.code ? `${item.code} - ` : ""}{item.description}</p>
                          <p className="text-sm text-muted-foreground">
                            Orcamento atual: {formatCurrency(item.resolved_unit_price)}
                            {stats?.count ? ` • menor cotacao: ${formatCurrency(stats.minPrice ?? 0)} • media: ${formatCurrency(stats.avgPrice ?? 0)}` : " • sem cotacoes ainda"}
                          </p>
                        </div>
                        <Badge variant={stats && stats.count > 0 ? "accent" : "secondary"}>
                          {stats?.count ?? 0} cotacao(oes)
                        </Badge>
                      </div>

                      {stats?.quotes.length ? (
                        <div className="mt-4 space-y-3">
                          {stats.quotes.map((quote) => (
                            <div key={quote.id} className="rounded-2xl bg-muted/60 p-4">
                              <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                                <div>
                                  <p className="font-medium">{supplierMap.get(quote.supplier_id ?? "")?.name || "Fornecedor removido"}</p>
                                  <p className="text-sm text-muted-foreground">
                                    {quote.description}
                                    {quote.lead_time_days !== null ? ` • prazo: ${quote.lead_time_days} dia(s)` : ""}
                                  </p>
                                  <p className="mt-2 text-sm font-semibold">{formatCurrency(quote.unit_price)}</p>
                                </div>
                                <form action={deleteSupplierQuoteAction}>
                                  <input type="hidden" name="quote_id" value={quote.id} />
                                  <input type="hidden" name="work_id" value={work.id} />
                                  <SubmitButton variant="ghost" pendingLabel="...">Excluir</SubmitButton>
                                </form>
                              </div>

                              <details className="mt-4 rounded-2xl border bg-white">
                                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">Editar cotacao</summary>
                                <form action={saveSupplierQuoteAction} className="grid gap-4 border-t px-4 pb-4 pt-4">
                                  <input type="hidden" name="work_id" value={work.id} />
                                  <input type="hidden" name="quote_id" value={quote.id} />
                                  <input type="hidden" name="budget_item_id" value={item.id} />
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <div className="space-y-2">
                                      <Label htmlFor={`quote-supplier-${quote.id}`}>Fornecedor</Label>
                                      <select id={`quote-supplier-${quote.id}`} name="supplier_id" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={quote.supplier_id || ""}>
                                        {work.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                                      </select>
                                    </div>
                                    <div className="space-y-2"><Label htmlFor={`quote-price-${quote.id}`}>Preco unitario</Label><Input id={`quote-price-${quote.id}`} name="unit_price" type="number" step="0.0001" min="0.0001" defaultValue={String(quote.unit_price)} required /></div>
                                  </div>
                                  <div className="grid gap-4 md:grid-cols-[1.4fr_0.8fr_auto]">
                                    <div className="space-y-2"><Label htmlFor={`quote-description-${quote.id}`}>Descricao</Label><Input id={`quote-description-${quote.id}`} name="description" defaultValue={quote.description} required /></div>
                                    <div className="space-y-2"><Label htmlFor={`quote-lead-${quote.id}`}>Prazo (dias)</Label><Input id={`quote-lead-${quote.id}`} name="lead_time_days" type="number" min="0" step="1" defaultValue={quote.lead_time_days ?? ""} /></div>
                                    <div className="flex items-end"><SubmitButton pendingLabel="Atualizando...">Atualizar cotacao</SubmitButton></div>
                                  </div>
                                </form>
                              </details>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Composicoes de custo</CardTitle>
            <CardDescription>Monte a composicao e use o custo total como base para os itens do orcamento.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <form action={createCompositionAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
              <input type="hidden" name="work_id" value={work.id} />
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-2"><Label htmlFor="composition_code">Codigo</Label><Input id="composition_code" name="code" placeholder="COMP-01" /></div>
                <div className="space-y-2 md:col-span-2"><Label htmlFor="composition_name">Nome</Label><Input id="composition_name" name="name" placeholder="Concreto estrutural fck 30 MPa" required /></div>
                <div className="space-y-2"><Label htmlFor="composition_unit">Unidade</Label><Input id="composition_unit" name="unit" placeholder="m3" /></div>
              </div>
              <div className="space-y-2"><Label htmlFor="notes">Observacoes</Label><Textarea id="notes" name="notes" placeholder="Memoria simplificada da composicao." /></div>
              <SubmitButton pendingLabel="Criando composicao...">Adicionar composicao</SubmitButton>
            </form>

            <div className="space-y-4">
              {work.cost_compositions.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Nenhuma composicao criada.</div>
              ) : (
                work.cost_compositions.map((composition) => {
                  const compositionTotal = calculateCompositionTotal(composition.composition_inputs);
                  return (
                    <div key={composition.id} className="rounded-2xl border p-4">
                      <form action={deleteCompositionAction} className="mb-3 flex justify-end">
                        <input type="hidden" name="composition_id" value={composition.id} />
                        <input type="hidden" name="work_id" value={work.id} />
                        <SubmitButton variant="ghost" pendingLabel="Removendo...">Excluir composicao</SubmitButton>
                      </form>
                      <p className="font-semibold">{composition.code ? `${composition.code} - ` : ""}{composition.name}</p>
                      <p className="text-sm text-muted-foreground">Unidade: {composition.unit || "-"} • Custo total: {formatCurrency(compositionTotal)}</p>
                      <form action={addCompositionInputAction} className="mt-4 grid gap-4 rounded-2xl bg-muted/60 p-4">
                        <input type="hidden" name="work_id" value={work.id} />
                        <input type="hidden" name="composition_id" value={composition.id} />
                        <div className="grid gap-4 md:grid-cols-4">
                          <div className="space-y-2 md:col-span-2"><Label htmlFor={`description-${composition.id}`}>Insumo</Label><Input id={`description-${composition.id}`} name="description" placeholder="Cimento CPII" required /></div>
                          <div className="space-y-2"><Label htmlFor={`unit-${composition.id}`}>Unidade</Label><Input id={`unit-${composition.id}`} name="unit" placeholder="sc" /></div>
                          <div className="space-y-2"><Label htmlFor={`quantity-${composition.id}`}>Quantidade</Label><Input id={`quantity-${composition.id}`} name="quantity" type="number" step="0.0001" defaultValue="0" required /></div>
                        </div>
                        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                          <div className="space-y-2"><Label htmlFor={`unit_cost-${composition.id}`}>Custo unitario</Label><Input id={`unit_cost-${composition.id}`} name="unit_cost" type="number" step="0.0001" defaultValue="0" required /></div>
                          <div className="flex items-end"><SubmitButton pendingLabel="Adicionando...">Adicionar insumo</SubmitButton></div>
                        </div>
                      </form>

                      <Table className="mt-4">
                        <TableHeader><TableRow><TableHead>Descricao</TableHead><TableHead>Qtd.</TableHead><TableHead>Unit.</TableHead><TableHead>Custo unit.</TableHead><TableHead>Total</TableHead></TableRow></TableHeader>
                        <TableBody>
                          {composition.composition_inputs.length === 0 ? (
                            <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Nenhum insumo cadastrado.</TableCell></TableRow>
                          ) : (
                            composition.composition_inputs.map((input) => (
                              <TableRow key={input.id}>
                                <TableCell>{input.description}</TableCell>
                                <TableCell>{formatNumber(input.quantity)}</TableCell>
                                <TableCell>{input.unit || "-"}</TableCell>
                                <TableCell>{formatCurrency(input.unit_cost)}</TableCell>
                                <TableCell>
                                  <div className="flex items-center justify-between gap-3">
                                    <span>{formatCurrency(input.quantity * input.unit_cost)}</span>
                                    <form action={deleteCompositionInputAction}>
                                      <input type="hidden" name="input_id" value={input.id} />
                                      <input type="hidden" name="work_id" value={work.id} />
                                      <SubmitButton variant="ghost" pendingLabel="...">Excluir</SubmitButton>
                                    </form>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Curva ABC</CardTitle>
            <CardDescription>Classificacao simples por participacao acumulada do custo.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Subtotal</TableHead><TableHead>Part.</TableHead><TableHead>Acum.</TableHead><TableHead>Classe</TableHead></TableRow></TableHeader>
              <TableBody>
                {summary.hydratedItems.sort((a, b) => b.subtotal - a.subtotal).map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>{item.description}</TableCell>
                    <TableCell>{formatCurrency(item.subtotal)}</TableCell>
                    <TableCell>{formatPercent(item.participation)}</TableCell>
                    <TableCell>{formatPercent(item.cumulative)}</TableCell>
                    <TableCell><Badge variant={item.abc_class === "A" ? "default" : item.abc_class === "B" ? "accent" : "secondary"}>{item.abc_class}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
