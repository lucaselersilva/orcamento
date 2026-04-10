import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import {
  addCompositionInputAction,
  createCompositionAction,
  deleteBudgetItemAction,
  deleteCompositionAction,
  deleteCompositionInputAction,
  deleteSupplierQuoteAction,
  importOfficialReferenceCompositionToWorkAction,
  saveBudgetItemAction,
  saveSupplierQuoteAction,
} from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { WorkNav } from "@/components/work-nav";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { calculateCompositionTotal, summarizeWork } from "@/lib/calculations";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { getOfficialReferenceOptions, getWorkById } from "@/lib/queries";

function compareCodes(left?: string | null, right?: string | null) {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, "pt-BR", { numeric: true, sensitivity: "base" });
}

function CollapsibleBlock({
  title,
  description,
  children,
  defaultOpen = false,
}: {
  title: string;
  description: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="rounded-3xl border bg-card shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge variant="outline">Expandir / recolher</Badge>
      </summary>
      <div className="border-t p-6">{children}</div>
    </details>
  );
}

function getBudgetItemPendingFlags(item: {
  reference_code?: string | null;
  reference_source: string | null;
  unit: string | null;
  quantity: number;
  reference_unit_price: number;
  real_unit_price: number;
}) {
  const flags: string[] = [];
  if ((item.reference_source || Number(item.reference_unit_price) > 0) && !item.reference_code) flags.push("Sem cod. ref.");
  if ((item.reference_code || Number(item.reference_unit_price) > 0) && !item.reference_source) flags.push("Sem fonte");
  if (!item.unit) flags.push("Sem unidade");
  if (Number(item.quantity) <= 0) flags.push("Qtd. zerada");
  if (Number(item.reference_unit_price) <= 0) flags.push("Valor planilha zerado");
  if (Number(item.real_unit_price) <= 0) flags.push("Valor a realizar zerado");
  return flags;
}

function hasCriticalBudgetItemIssues(item: {
  reference_source: string | null;
  unit: string | null;
  quantity: number;
  reference_unit_price: number;
}) {
  return (
    !item.reference_source ||
    !item.unit ||
    Number(item.quantity) <= 0 ||
    Number(item.reference_unit_price) <= 0
  );
}

function wouldCreateHierarchyCycle(
  itemId: string,
  parentId: string | null,
  items: Array<{ id: string; parent_id: string | null }>,
) {
  if (!parentId) return false;
  if (itemId === parentId) return true;

  const parentMap = new Map(items.map((item) => [item.id, item.parent_id]));
  const visited = new Set<string>();
  let currentParent: string | null = parentId;

  while (currentParent) {
    if (currentParent === itemId || visited.has(currentParent)) {
      return true;
    }

    visited.add(currentParent);
    currentParent = parentMap.get(currentParent) ?? null;
  }

  return false;
}

export default async function WorkBudgetItemsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string; filter?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [work, referenceCatalog] = await Promise.all([getWorkById(id), getOfficialReferenceOptions()]);

  if (!work) {
    notFound();
  }

  const summary = summarizeWork(work, work.budget_items, work.cost_compositions);
  const sortedHydratedItems = [...summary.hydratedItems].sort((left, right) => compareCodes(left.code, right.code));
  const sortedBudgetItems = [...work.budget_items].sort((left, right) => compareCodes(left.code, right.code));
  const sortedCompositions = [...work.cost_compositions].sort(
    (left, right) =>
      compareCodes(left.code, right.code) ||
      left.name.localeCompare(right.name, "pt-BR", { sensitivity: "base" }),
  );
  const officialReferenceMap = new Map(
    referenceCatalog.compositions.map((composition) => [composition.id, composition]),
  );
  const supplierMap = new Map(work.suppliers.map((supplier) => [supplier.id, supplier]));
  const quoteCountBySupplier = new Map(
    work.suppliers.map((supplier) => [
      supplier.id,
      work.supplier_quotes.filter((quote) => quote.supplier_id === supplier.id).length,
    ]),
  );
  const quoteStatsByItem = new Map(
    sortedHydratedItems.map((item) => {
      const quotes = work.supplier_quotes.filter((quote) => quote.budget_item_id === item.id);
      const minPrice = quotes.length ? Math.min(...quotes.map((quote) => Number(quote.unit_price))) : null;
      const avgPrice = quotes.length
        ? quotes.reduce((total, quote) => total + Number(quote.unit_price), 0) / quotes.length
        : null;

      return [item.id, { quotes, count: quotes.length, minPrice, avgPrice }] as const;
    }),
  );
  const quotedItemsCount = Array.from(quoteStatsByItem.values()).filter((entry) => entry.count > 0).length;
  const pendingItemsCount = sortedHydratedItems.filter((item) => getBudgetItemPendingFlags(item).length > 0).length;
  const criticalItemsCount = sortedHydratedItems.filter((item) => hasCriticalBudgetItemIssues(item)).length;
  const markupItemsCount = sortedHydratedItems.filter((item) => item.budget_vs_real_direction === "up").length;
  const markdownItemsCount = sortedHydratedItems.filter((item) => item.budget_vs_real_direction === "down").length;
  const activeFilter =
    query.filter === "pending" ||
    query.filter === "critical" ||
    query.filter === "markup" ||
    query.filter === "markdown"
      ? query.filter
      : "all";
  const visibleHydratedItems =
    activeFilter === "pending"
      ? sortedHydratedItems.filter((item) => getBudgetItemPendingFlags(item).length > 0)
      : activeFilter === "critical"
        ? sortedHydratedItems.filter((item) => hasCriticalBudgetItemIssues(item))
        : activeFilter === "markup"
          ? sortedHydratedItems.filter((item) => item.budget_vs_real_direction === "up")
          : activeFilter === "markdown"
            ? sortedHydratedItems.filter((item) => item.budget_vs_real_direction === "down")
        : sortedHydratedItems;
  const officialAlerts = summary.hydratedItems
    .map((item) => {
      const composition = work.cost_compositions.find((candidate) => candidate.id === item.composition_id);
      const officialReferenceId =
        item.official_reference_composition_id || composition?.official_reference_composition_id || null;
      const officialReference = officialReferenceId ? officialReferenceMap.get(officialReferenceId) : null;

      if (!officialReference || Number(officialReference.unit_price) <= 0) {
        return null;
      }

      const diffPct = ((item.resolved_unit_price - Number(officialReference.unit_price)) / Number(officialReference.unit_price)) * 100;
      return {
        item,
        officialReference,
        diffPct,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .filter((entry) => Math.abs(entry.diffPct) >= 15)
    .sort((left, right) => Math.abs(right.diffPct) - Math.abs(left.diffPct));

  return (
    <div className="space-y-6">
      <WorkNav
        workId={work.id}
        workName={work.name}
        status={work.status}
        clientAgency={work.client_agency}
        bidNumber={work.bid_number}
        current="budget"
      />

      <MessageBanner type="success" message={query.success} />
      <MessageBanner type="error" message={query.error} />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Itens orcamentarios</CardDescription>
            <CardTitle>{summary.hydratedItems.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Composicoes</CardDescription>
            <CardTitle>{work.cost_compositions.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cotacoes lancadas</CardDescription>
            <CardTitle>{work.supplier_quotes.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Itens cotados</CardDescription>
            <CardTitle>{quotedItemsCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Alertas vs base</CardDescription>
            <CardTitle>{officialAlerts.length}</CardTitle>
          </CardHeader>
        </Card>
      </section>

      <CollapsibleBlock
        title="Composicoes oficiais e alertas"
        description="Importe referencias oficiais e acompanhe divergencias relevantes entre a obra e a base."
      >
        <section className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Composicoes oficiais</CardTitle>
            <CardDescription>Importe referencias SINAPI, SICRO e outras bases oficiais para dentro do modulo atual de composicoes.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {referenceCatalog.compositions.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhuma base oficial disponivel ainda. Cadastre em <Link href="/references" className="font-semibold text-primary">Bases oficiais</Link>.
              </div>
            ) : (
              <form action={importOfficialReferenceCompositionToWorkAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
                <input type="hidden" name="work_id" value={work.id} />
                <div className="space-y-2">
                  <Label htmlFor="official_reference_composition_id">Referencia oficial</Label>
                  <select
                    id="official_reference_composition_id"
                    name="official_reference_composition_id"
                    className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    defaultValue={referenceCatalog.compositions[0]?.id ?? ""}
                  >
                    {referenceCatalog.compositions.map((composition) => (
                      <option key={composition.id} value={composition.id}>
                        {composition.base?.source_system || "Base"} {composition.code} - {composition.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                  A importacao cria uma composicao da obra vinculada a referencia oficial, com custo base inicial igual ao preco unitario oficial.
                </div>
                <SubmitButton pendingLabel="Importando referencia...">Importar composicao oficial</SubmitButton>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Alertas de comparacao</CardTitle>
            <CardDescription>Itens ligados a referencia oficial com diferenca relevante entre preco da obra e preco base.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {officialAlerts.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhum alerta de comparacao no momento.
              </div>
            ) : (
              officialAlerts.slice(0, 8).map(({ item, officialReference, diffPct }) => (
                <div key={item.id} className="rounded-2xl border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.code ? `${item.code} - ` : ""}{item.description}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Ref. {officialReference.base?.source_system || "Base"} {officialReference.code} • obra {formatCurrency(item.resolved_unit_price)} • base {formatCurrency(officialReference.unit_price)}
                      </p>
                    </div>
                    <Badge variant={Math.abs(diffPct) >= 30 ? "outline" : "accent"}>{formatPercent(diffPct)}</Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
        </section>
      </CollapsibleBlock>

      <CollapsibleBlock
        title="Itens orcamentarios"
        description="Cadastre itens com valor da planilha, valor real praticavel e BDI individual."
      >
      <Card>
        <CardHeader>
          <CardTitle>Itens orcamentarios</CardTitle>
          <CardDescription>CRUD inicial da planilha hierarquica e composicoes vinculadas.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed p-4">
            <span className="text-sm text-muted-foreground">Filtro rapido:</span>
            <Link
              href={`/works/${work.id}/budget-items`}
              className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                activeFilter === "all" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
              }`}
            >
              Todos ({sortedHydratedItems.length})
            </Link>
            <Link
              href={`/works/${work.id}/budget-items?filter=pending`}
              className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                activeFilter === "pending" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
              }`}
            >
              Com pendencia ({pendingItemsCount})
            </Link>
            <Link
              href={`/works/${work.id}/budget-items?filter=critical`}
              className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                activeFilter === "critical" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
              }`}
            >
              Incompletos criticos ({criticalItemsCount})
            </Link>
            <Link
              href={`/works/${work.id}/budget-items?filter=markup`}
              className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                activeFilter === "markup" ? "bg-emerald-600 text-white" : "bg-muted text-foreground"
              }`}
            >
              Mark up ({markupItemsCount})
            </Link>
            <Link
              href={`/works/${work.id}/budget-items?filter=markdown`}
              className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                activeFilter === "markdown" ? "bg-rose-600 text-white" : "bg-muted text-foreground"
              }`}
            >
              Mark down ({markdownItemsCount})
            </Link>
          </div>

          <form action={saveBudgetItemAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
            <input type="hidden" name="work_id" value={work.id} />
            <div className="grid gap-4 md:grid-cols-6 xl:grid-cols-8">
              <div className="space-y-2">
                <Label htmlFor="code">Codigo</Label>
                <Input id="code" name="code" placeholder="1.1.1" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reference_code">Codigo de referencia</Label>
                <Input id="reference_code" name="reference_code" placeholder="96523" />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="description">Descricao</Label>
                <Input id="description" name="description" placeholder="Escavacao mecanizada" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="unit">Unidade</Label>
                <Input id="unit" name="unit" placeholder="m3" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reference_source">Fonte / banco</Label>
                <Input id="reference_source" name="reference_source" placeholder="SINAPI" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="quantity">Quantidade</Label>
                <Input id="quantity" name="quantity" type="number" step="0.0001" defaultValue="0" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reference_unit_price">Valor planilha</Label>
                <Input
                  id="reference_unit_price"
                  name="reference_unit_price"
                  type="number"
                  step="0.0001"
                  defaultValue="0"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="unit_price">Valor a realizar</Label>
                <Input id="unit_price" name="unit_price" type="number" step="0.0001" defaultValue="0" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="item_bdi_pct">BDI do item (%)</Label>
                <Input id="item_bdi_pct" name="item_bdi_pct" type="number" step="0.0001" defaultValue="0" />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="parent_id">Item pai</Label>
                <select
                  id="parent_id"
                  name="parent_id"
                  className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  defaultValue=""
                >
                  <option value="">Sem pai</option>
                  {sortedBudgetItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code ? `${item.code} - ` : ""}
                      {item.description}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="composition_id">Composicao vinculada</Label>
                <select
                  id="composition_id"
                  name="composition_id"
                  className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  defaultValue=""
                >
                  <option value="">Preco manual</option>
                  {sortedCompositions.map((composition) => (
                    <option key={composition.id} value={composition.id}>
                      {composition.code ? `${composition.code} - ` : ""}
                      {composition.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="official_reference_composition_id">Ref. oficial</Label>
                <select
                  id="official_reference_composition_id"
                  name="official_reference_composition_id"
                  className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  defaultValue=""
                >
                  <option value="">Sem referencia</option>
                  {referenceCatalog.compositions.map((composition) => (
                    <option key={composition.id} value={composition.id}>
                      {composition.base?.source_system || "Base"} {composition.code} - {composition.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <SubmitButton pendingLabel="Salvando item...">Adicionar item</SubmitButton>
              </div>
            </div>
            <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
              Use uma destas estrategias por item:
              <br />
              1. informar valor real maior que zero
              <br />
              2. vincular uma composicao e deixar o valor real zerado
            </div>
          </form>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Codigo</TableHead>
                <TableHead>Descricao</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Ref. oficial</TableHead>
                <TableHead>Qtd.</TableHead>
                <TableHead>Planilha</TableHead>
                <TableHead>Valor a realizar</TableHead>
                <TableHead>BDI item</TableHead>
                <TableHead>Valor total</TableHead>
                <TableHead>Dif. base</TableHead>
                <TableHead>Valor realizado</TableHead>
                <TableHead>ABC</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.hydratedItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={13} className="text-center text-muted-foreground">
                    Nenhum item orcamentario cadastrado.
                  </TableCell>
                </TableRow>
              ) : (
                visibleHydratedItems.map((item) => (
                  <TableRow
                    key={item.id}
                    className={getBudgetItemPendingFlags(item).length > 0 ? "bg-amber-50/50" : undefined}
                  >
                    {(() => {
                      const pendingFlags = getBudgetItemPendingFlags(item);
                      const composition = work.cost_compositions.find((candidate) => candidate.id === item.composition_id);
                      const officialReferenceId =
                        item.official_reference_composition_id || composition?.official_reference_composition_id || null;
                      const officialReference = officialReferenceId ? officialReferenceMap.get(officialReferenceId) : null;
                      const originLabel = item.composition_id
                        ? composition?.official_reference_composition_id
                          ? "Composicao oficial"
                          : "Composicao"
                        : officialReference
                          ? "Manual + ref."
                          : "Manual";

                      return (
                        <>
                    <TableCell>{item.code || "-"}</TableCell>
                    <TableCell>
                      <div className="space-y-2">
                        <p className="font-medium">{item.description}</p>
                        <div className="flex flex-wrap gap-2">
                          {item.reference_code ? <Badge variant="outline">Ref. {item.reference_code}</Badge> : null}
                          {item.reference_source ? <Badge variant="secondary">Fonte {item.reference_source}</Badge> : null}
                          {pendingFlags.map((flag) => (
                            <Badge key={flag} variant="outline">
                              {flag}
                            </Badge>
                          ))}
                        </div>
                        {item.parent_id ? (
                          <p className="text-xs text-muted-foreground">Item vinculado a outro nivel</p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={originLabel === "Manual" ? "secondary" : "accent"}>
                        {originLabel}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {officialReference ? (
                        <div className="text-sm">
                          <p className="font-medium">{officialReference.code}</p>
                          <p className="text-muted-foreground">{officialReference.base?.source_system || "Base"}</p>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>{formatNumber(item.quantity)}</TableCell>
                    <TableCell>{formatCurrency(item.reference_unit_price)}</TableCell>
                    <TableCell>{formatCurrency(item.real_unit_price)}</TableCell>
                    <TableCell>{formatPercent(item.item_bdi_pct)}</TableCell>
                    <TableCell>{formatCurrency(item.budgeted_total)}</TableCell>
                    <TableCell>
                      {item.budget_vs_real_diff_pct === null ? (
                        <span className="text-muted-foreground">-</span>
                      ) : item.budget_vs_real_direction === "up" ? (
                        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                          <TrendingUp className="mr-1 h-3.5 w-3.5" />
                          {formatPercent(item.budget_vs_real_diff_pct)}
                        </Badge>
                      ) : item.budget_vs_real_direction === "down" ? (
                        <Badge className="bg-rose-600 text-white hover:bg-rose-600">
                          <TrendingDown className="mr-1 h-3.5 w-3.5" />
                          {formatPercent(item.budget_vs_real_diff_pct)}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">{formatPercent(item.budget_vs_real_diff_pct)}</Badge>
                      )}
                    </TableCell>
                    <TableCell>{formatCurrency(item.subtotal)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={item.abc_class === "A" ? "default" : item.abc_class === "B" ? "accent" : "secondary"}
                      >
                        {item.abc_class}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <form action={deleteBudgetItemAction}>
                        <input type="hidden" name="item_id" value={item.id} />
                        <input type="hidden" name="work_id" value={work.id} />
                        <SubmitButton variant="ghost" pendingLabel="...">
                          Excluir
                        </SubmitButton>
                      </form>
                    </TableCell>
                        </>
                      );
                    })()}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      </CollapsibleBlock>

      {summary.hydratedItems.length > 0 ? (
        <CollapsibleBlock
          title="Editar itens existentes"
          description="Abra apenas o item que quiser ajustar para evitar poluicao visual na planilha."
          defaultOpen={activeFilter !== "all"}
        >
        <Card>
          <CardHeader>
            <CardTitle>Editar itens existentes</CardTitle>
            <CardDescription>
              Abra apenas o item que quiser ajustar para evitar poluicao visual na planilha.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed p-4">
              <span className="text-sm text-muted-foreground">Editar por filtro:</span>
              <Link
                href={`/works/${work.id}/budget-items`}
                className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                  activeFilter === "all" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                }`}
              >
                Todos ({sortedHydratedItems.length})
              </Link>
              <Link
                href={`/works/${work.id}/budget-items?filter=pending`}
                className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                  activeFilter === "pending" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                }`}
              >
                Com pendencia ({pendingItemsCount})
              </Link>
              <Link
                href={`/works/${work.id}/budget-items?filter=critical`}
                className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                  activeFilter === "critical" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                }`}
              >
                Incompletos criticos ({criticalItemsCount})
              </Link>
              <Link
                href={`/works/${work.id}/budget-items?filter=markup`}
                className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                  activeFilter === "markup" ? "bg-emerald-600 text-white" : "bg-muted text-foreground"
                }`}
              >
                Mark up ({markupItemsCount})
              </Link>
              <Link
                href={`/works/${work.id}/budget-items?filter=markdown`}
                className={`inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium ${
                  activeFilter === "markdown" ? "bg-rose-600 text-white" : "bg-muted text-foreground"
                }`}
              >
                Mark down ({markdownItemsCount})
              </Link>
            </div>

            {visibleHydratedItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhum item encontrado para o filtro atual.
              </div>
            ) : null}

            {visibleHydratedItems.map((item) => {
              const pendingFlags = getBudgetItemPendingFlags(item);
              const hasHierarchyIssue = wouldCreateHierarchyCycle(item.id, item.parent_id, sortedBudgetItems);
              const allowedParentOptions = sortedBudgetItems.filter(
                (candidate) => candidate.id !== item.id && !wouldCreateHierarchyCycle(item.id, candidate.id, sortedBudgetItems),
              );

              return (
                <details key={`edit-${item.id}`} className="rounded-2xl border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4">
                    <div className="space-y-2">
                      <p className="font-medium">
                        {item.code ? `${item.code} - ` : ""}
                        {item.description}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatNumber(item.quantity)} {item.unit || "un"} -{" "}
                        {item.composition_id ? "Composicao vinculada" : "Valor a realizar manual"} - planilha{" "}
                        {formatCurrency(item.reference_unit_price)} - realizar {formatCurrency(item.real_unit_price)} - total{" "}
                        {formatCurrency(item.budgeted_total)}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {item.reference_code ? <Badge variant="outline">Ref. {item.reference_code}</Badge> : null}
                        {item.reference_source ? <Badge variant="secondary">Fonte {item.reference_source}</Badge> : null}
                        {item.budget_vs_real_direction === "up" ? (
                          <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                            <TrendingUp className="mr-1 h-3.5 w-3.5" />
                            {formatPercent(item.budget_vs_real_diff_pct ?? 0)}
                          </Badge>
                        ) : item.budget_vs_real_direction === "down" ? (
                          <Badge className="bg-rose-600 text-white hover:bg-rose-600">
                            <TrendingDown className="mr-1 h-3.5 w-3.5" />
                            {formatPercent(item.budget_vs_real_diff_pct ?? 0)}
                          </Badge>
                        ) : null}
                        {hasHierarchyIssue ? <Badge variant="outline">Hierarquia invalida</Badge> : null}
                        {pendingFlags.map((flag) => (
                          <Badge key={flag} variant="outline">
                            {flag}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <Badge variant={pendingFlags.length > 0 ? "outline" : "accent"}>
                      {pendingFlags.length > 0 ? "Pendente" : "Completo"}
                    </Badge>
                  </summary>
                  <form action={saveBudgetItemAction} className="grid gap-4 border-t px-4 pb-4 pt-4">
                  <input type="hidden" name="work_id" value={work.id} />
                  <input type="hidden" name="item_id" value={item.id} />
                  <div className="grid gap-4 md:grid-cols-6 xl:grid-cols-8">
                    <div className="space-y-2">
                      <Label htmlFor={`code-edit-${item.id}`}>Codigo</Label>
                      <Input id={`code-edit-${item.id}`} name="code" defaultValue={item.code || ""} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`reference-code-edit-${item.id}`}>Codigo de referencia</Label>
                      <Input
                        id={`reference-code-edit-${item.id}`}
                        name="reference_code"
                        defaultValue={item.reference_code || ""}
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor={`description-edit-${item.id}`}>Descricao</Label>
                      <Input id={`description-edit-${item.id}`} name="description" defaultValue={item.description} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`unit-edit-${item.id}`}>Unidade</Label>
                      <Input id={`unit-edit-${item.id}`} name="unit" defaultValue={item.unit || ""} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`reference-source-edit-${item.id}`}>Fonte / banco</Label>
                      <Input
                        id={`reference-source-edit-${item.id}`}
                        name="reference_source"
                        defaultValue={item.reference_source || ""}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`quantity-edit-${item.id}`}>Quantidade</Label>
                      <Input
                        id={`quantity-edit-${item.id}`}
                        name="quantity"
                        type="number"
                        step="0.0001"
                        defaultValue={String(item.quantity)}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`reference-unit-price-edit-${item.id}`}>Valor planilha</Label>
                      <Input
                        id={`reference-unit-price-edit-${item.id}`}
                        name="reference_unit_price"
                        type="number"
                        step="0.0001"
                        defaultValue={String(item.reference_unit_price)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`unit-price-edit-${item.id}`}>Valor a realizar</Label>
                      <Input
                        id={`unit-price-edit-${item.id}`}
                        name="unit_price"
                        type="number"
                        step="0.0001"
                        defaultValue={String(item.real_unit_price)}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`item-bdi-edit-${item.id}`}>BDI do item (%)</Label>
                      <Input
                        id={`item-bdi-edit-${item.id}`}
                        name="item_bdi_pct"
                        type="number"
                        step="0.0001"
                        defaultValue={String(item.item_bdi_pct)}
                      />
                    </div>
                  </div>
                  {hasHierarchyIssue ? (
                    <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                      O item pai atual cria um ciclo. Escolha outro item pai ou use "Sem pai" para conseguir salvar.
                    </div>
                  ) : null}
                  <div className="grid gap-4 md:grid-cols-[1fr_1fr_1fr_auto]">
                    <div className="space-y-2">
                      <Label htmlFor={`parent-edit-${item.id}`}>Item pai</Label>
                      <select
                        id={`parent-edit-${item.id}`}
                        name="parent_id"
                        className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        defaultValue={hasHierarchyIssue ? "" : item.parent_id || ""}
                      >
                        <option value="">Sem pai</option>
                        {allowedParentOptions.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.code ? `${candidate.code} - ` : ""}
                            {candidate.description}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`composition-edit-${item.id}`}>Composicao</Label>
                      <select
                        id={`composition-edit-${item.id}`}
                        name="composition_id"
                        className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        defaultValue={item.composition_id || ""}
                      >
                        <option value="">Preco manual</option>
                        {sortedCompositions.map((composition) => (
                          <option key={composition.id} value={composition.id}>
                            {composition.code ? `${composition.code} - ` : ""}
                            {composition.name}
                          </option>
                        ))}
                        </select>
                      </div>
                    <div className="space-y-2">
                      <Label htmlFor={`official-reference-edit-${item.id}`}>Ref. oficial</Label>
                      <select
                        id={`official-reference-edit-${item.id}`}
                        name="official_reference_composition_id"
                        className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        defaultValue={item.official_reference_composition_id || ""}
                      >
                        <option value="">Sem referencia</option>
                        {referenceCatalog.compositions.map((composition) => (
                          <option key={composition.id} value={composition.id}>
                            {composition.base?.source_system || "Base"} {composition.code} - {composition.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end">
                      <SubmitButton pendingLabel="Salvando...">Atualizar item</SubmitButton>
                    </div>
                  </div>
                  </form>
                </details>
              );
            })}
          </CardContent>
        </Card>
        </CollapsibleBlock>
      ) : null}

      <CollapsibleBlock
        title="Base de fornecedores e cotacoes"
        description="Centralize contatos e acompanhe referencias de mercado sem deixar a tela principal explodir."
        defaultOpen={false}
      >
      <section className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <CardHeader>
            <CardTitle>Base de fornecedores</CardTitle>
            <CardDescription>
              Fornecedores agora sao reutilizaveis entre obras. O cadastro completo fica em uma area propria.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="rounded-2xl border border-dashed p-4">
              <p className="text-sm text-muted-foreground">
                Use a base global para manter fornecedores organizados e reaproveitar contatos em multiplas licitacoes.
              </p>
              <Link
                href="/suppliers"
                className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-secondary px-4 text-sm font-semibold text-secondary-foreground"
              >
                Abrir base de fornecedores
              </Link>
            </div>

            <div className="space-y-4">
              {work.suppliers.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhum fornecedor cadastrado na base ainda.
                </div>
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
                  <select
                    id="quote_item"
                    name="budget_item_id"
                    className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Selecione um item
                    </option>
                    {sortedHydratedItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code ? `${item.code} - ` : ""}
                        {item.description}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quote_supplier">Fornecedor</Label>
                  <select
                    id="quote_supplier"
                    name="supplier_id"
                    className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Selecione um fornecedor
                    </option>
                    {work.suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-[1.4fr_0.8fr_0.8fr]">
                <div className="space-y-2">
                  <Label htmlFor="quote_description">Descricao</Label>
                  <Input id="quote_description" name="description" placeholder="Cotacao recebida por e-mail em 08/04" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quote_price">Preco unitario</Label>
                  <Input id="quote_price" name="unit_price" type="number" step="0.0001" min="0.0001" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quote_lead_time">Prazo (dias)</Label>
                  <Input id="quote_lead_time" name="lead_time_days" type="number" min="0" step="1" />
                </div>
              </div>
              <SubmitButton pendingLabel="Salvando cotacao...">Adicionar cotacao</SubmitButton>
            </form>

            <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
              Cobertura atual: {quotedItemsCount} de {summary.hydratedItems.length} item(ns) com pelo menos uma cotacao registrada.
            </div>

            <div className="space-y-4">
              {summary.hydratedItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Cadastre itens orcamentarios antes de lancar cotacoes.
                </div>
              ) : (
                sortedHydratedItems.map((item) => {
                  const stats = quoteStatsByItem.get(item.id);

                  return (
                    <div key={`quotes-${item.id}`} className="rounded-2xl border p-4">
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div>
                          <p className="font-semibold">
                            {item.code ? `${item.code} - ` : ""}
                            {item.description}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Orcamento atual: {formatCurrency(item.resolved_unit_price)}
                            {stats?.count
                              ? ` • menor cotacao: ${formatCurrency(stats.minPrice ?? 0)} • media: ${formatCurrency(stats.avgPrice ?? 0)}`
                              : " • sem cotacoes ainda"}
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
                                  <p className="font-medium">
                                    {supplierMap.get(quote.supplier_id ?? "")?.name || "Fornecedor removido"}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    {quote.description}
                                    {quote.lead_time_days !== null ? ` • prazo: ${quote.lead_time_days} dia(s)` : ""}
                                  </p>
                                  <p className="mt-2 text-sm font-semibold">{formatCurrency(quote.unit_price)}</p>
                                </div>
                                <form action={deleteSupplierQuoteAction}>
                                  <input type="hidden" name="quote_id" value={quote.id} />
                                  <input type="hidden" name="work_id" value={work.id} />
                                  <SubmitButton variant="ghost" pendingLabel="...">
                                    Excluir
                                  </SubmitButton>
                                </form>
                              </div>

                              <details className="mt-4 rounded-2xl border bg-white">
                                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
                                  Editar cotacao
                                </summary>
                                <form action={saveSupplierQuoteAction} className="grid gap-4 border-t px-4 pb-4 pt-4">
                                  <input type="hidden" name="work_id" value={work.id} />
                                  <input type="hidden" name="quote_id" value={quote.id} />
                                  <input type="hidden" name="budget_item_id" value={item.id} />
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <div className="space-y-2">
                                      <Label htmlFor={`quote-supplier-${quote.id}`}>Fornecedor</Label>
                                      <select
                                        id={`quote-supplier-${quote.id}`}
                                        name="supplier_id"
                                        className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        defaultValue={quote.supplier_id || ""}
                                      >
                                        {work.suppliers.map((supplier) => (
                                          <option key={supplier.id} value={supplier.id}>
                                            {supplier.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="space-y-2">
                                      <Label htmlFor={`quote-price-${quote.id}`}>Preco unitario</Label>
                                      <Input
                                        id={`quote-price-${quote.id}`}
                                        name="unit_price"
                                        type="number"
                                        step="0.0001"
                                        min="0.0001"
                                        defaultValue={String(quote.unit_price)}
                                        required
                                      />
                                    </div>
                                  </div>
                                  <div className="grid gap-4 md:grid-cols-[1.4fr_0.8fr_auto]">
                                    <div className="space-y-2">
                                      <Label htmlFor={`quote-description-${quote.id}`}>Descricao</Label>
                                      <Input id={`quote-description-${quote.id}`} name="description" defaultValue={quote.description} required />
                                    </div>
                                    <div className="space-y-2">
                                      <Label htmlFor={`quote-lead-${quote.id}`}>Prazo (dias)</Label>
                                      <Input
                                        id={`quote-lead-${quote.id}`}
                                        name="lead_time_days"
                                        type="number"
                                        min="0"
                                        step="1"
                                        defaultValue={quote.lead_time_days ?? ""}
                                      />
                                    </div>
                                    <div className="flex items-end">
                                      <SubmitButton pendingLabel="Atualizando...">Atualizar cotacao</SubmitButton>
                                    </div>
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
      </CollapsibleBlock>

      <CollapsibleBlock
        title="Composicoes e curva ABC"
        description="Monte composicoes, use-as nos itens e acompanhe a classificacao ABC do orcamento."
        defaultOpen={false}
      >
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
                <div className="space-y-2">
                  <Label htmlFor="composition_code">Codigo</Label>
                  <Input id="composition_code" name="code" placeholder="COMP-01" />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="composition_name">Nome</Label>
                  <Input id="composition_name" name="name" placeholder="Concreto estrutural fck 30 MPa" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="composition_unit">Unidade</Label>
                  <Input id="composition_unit" name="unit" placeholder="m3" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Observacoes</Label>
                <Textarea id="notes" name="notes" placeholder="Memoria simplificada da composicao." />
              </div>
              <SubmitButton pendingLabel="Criando composicao...">Adicionar composicao</SubmitButton>
            </form>

            <div className="space-y-4">
              {work.cost_compositions.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhuma composicao criada.
                </div>
              ) : (
                sortedCompositions.map((composition) => {
                  const compositionTotal = calculateCompositionTotal(composition.composition_inputs);
                  const officialReference = composition.official_reference_composition_id
                    ? officialReferenceMap.get(composition.official_reference_composition_id)
                    : null;
                  return (
                    <div key={composition.id} className="rounded-2xl border p-4">
                      <form action={deleteCompositionAction} className="mb-3 flex justify-end">
                        <input type="hidden" name="composition_id" value={composition.id} />
                        <input type="hidden" name="work_id" value={work.id} />
                        <SubmitButton variant="ghost" pendingLabel="Removendo...">Excluir composicao</SubmitButton>
                      </form>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold">{composition.code ? `${composition.code} - ` : ""}{composition.name}</p>
                        {officialReference ? <Badge variant="accent">{officialReference.base?.source_system || "Base"} {officialReference.code}</Badge> : null}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Unidade: {composition.unit || "-"} • Custo total: {formatCurrency(compositionTotal)}
                      </p>
                      <form action={addCompositionInputAction} className="mt-4 grid gap-4 rounded-2xl bg-muted/60 p-4">
                        <input type="hidden" name="work_id" value={work.id} />
                        <input type="hidden" name="composition_id" value={composition.id} />
                        <div className="grid gap-4 md:grid-cols-4">
                          <div className="space-y-2 md:col-span-2">
                            <Label htmlFor={`description-${composition.id}`}>Insumo</Label>
                            <Input id={`description-${composition.id}`} name="description" placeholder="Cimento CPII" required />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor={`unit-${composition.id}`}>Unidade</Label>
                            <Input id={`unit-${composition.id}`} name="unit" placeholder="sc" />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor={`quantity-${composition.id}`}>Quantidade</Label>
                            <Input id={`quantity-${composition.id}`} name="quantity" type="number" step="0.0001" defaultValue="0" required />
                          </div>
                        </div>
                        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                          <div className="space-y-2">
                            <Label htmlFor={`unit_cost-${composition.id}`}>Custo unitario</Label>
                            <Input id={`unit_cost-${composition.id}`} name="unit_cost" type="number" step="0.0001" defaultValue="0" required />
                          </div>
                          <div className="flex items-end">
                            <SubmitButton pendingLabel="Adicionando...">Adicionar insumo</SubmitButton>
                          </div>
                        </div>
                      </form>

                      <Table className="mt-4">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Descricao</TableHead>
                            <TableHead>Qtd.</TableHead>
                            <TableHead>Unit.</TableHead>
                            <TableHead>Custo unit.</TableHead>
                            <TableHead>Total</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {composition.composition_inputs.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center text-muted-foreground">
                                Nenhum insumo cadastrado.
                              </TableCell>
                            </TableRow>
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
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Subtotal</TableHead>
                  <TableHead>Part.</TableHead>
                  <TableHead>Acum.</TableHead>
                  <TableHead>Classe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...summary.hydratedItems]
                  .sort((a, b) => b.subtotal - a.subtotal)
                  .map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>{item.description}</TableCell>
                      <TableCell>{formatCurrency(item.subtotal)}</TableCell>
                      <TableCell>{formatPercent(item.participation)}</TableCell>
                      <TableCell>{formatPercent(item.cumulative)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={item.abc_class === "A" ? "default" : item.abc_class === "B" ? "accent" : "secondary"}
                        >
                          {item.abc_class}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>
      </CollapsibleBlock>
    </div>
  );
}
