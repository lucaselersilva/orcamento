import Link from "next/link";
import { notFound } from "next/navigation";
import { updateWorkAction, updateWorkPrimaryReferenceAction } from "@/app/actions";
import { InconsistencyList } from "@/components/inconsistency-list";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { WorkReferenceSetupForm } from "@/components/work-reference-setup-form";
import { WorkNav } from "@/components/work-nav";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { summarizeWork } from "@/lib/calculations";
import { formatCurrency, formatPercent } from "@/lib/format";
import { detectWorkInconsistencies } from "@/lib/inconsistencies";
import { getOfficialReferenceOptions, getWorkById } from "@/lib/queries";

const statuses = [
  { value: "em_analise", label: "Em analise" },
  { value: "em_orcamento", label: "Em orcamento" },
  { value: "proposta_final", label: "Proposta final" },
  { value: "arquivada", label: "Arquivada" },
];

const brazilianStates = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
  "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export default async function WorkSummaryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [work, referenceCatalog] = await Promise.all([getWorkById(id), getOfficialReferenceOptions()]);

  if (!work) {
    notFound();
  }

  const summary = summarizeWork(work, work.budget_items, work.cost_compositions);
  const issues = detectWorkInconsistencies(work, summary.hydratedItems, work.cost_compositions, work.bid_documents);
  const pendingSuggestions = work.budget_item_suggestions.filter((suggestion) => suggestion.status === "pending_review");
  const quotedItemsCount = new Set(work.supplier_quotes.map((quote) => quote.budget_item_id).filter(Boolean)).size;
  const itemsWithoutQuotesCount = Math.max(0, summary.hydratedItems.length - quotedItemsCount);
  const availableBases = referenceCatalog.bases.filter((base) => base.scope === "custom" || base.is_published || base.is_active);
  const primaryProfile = work.work_reference_profiles.find((profile) => profile.role === "primary");
  const auxiliaryProfiles = work.work_reference_profiles.filter((profile) => profile.role === "auxiliary");
  const familyOptions = Array.from(
    new Map(
      availableBases.map((base) => [
        base.family_key,
        {
          familyKey: base.family_key,
          label: base.source_system,
        },
      ]),
    ).values(),
  ).sort((left, right) => left.label.localeCompare(right.label));
  const selectedFamilyKey = primaryProfile?.family_key ?? familyOptions[0]?.familyKey ?? "";
  const selectedFamilyBases = availableBases.filter((base) => base.family_key === selectedFamilyKey);
  const dateOptions = Array.from(
    new Set(selectedFamilyBases.map((base) => base.base_date).filter((value): value is string => Boolean(value))),
  ).sort((left, right) => right.localeCompare(left));
  const availableStateOptions = Array.from(
    new Set(selectedFamilyBases.map((base) => base.state_code).filter((value): value is string => Boolean(value))),
  ).sort();
  const stateOptions = availableStateOptions.length > 0 ? availableStateOptions : brazilianStates;
  const selectedBaseDate =
    primaryProfile?.base_date ??
    selectedFamilyBases.find((base) => base.is_active)?.base_date ??
    selectedFamilyBases[0]?.base_date ??
    "";
  const selectedStateCode =
    primaryProfile?.state_code ??
    selectedFamilyBases.find((base) => base.is_active)?.state_code ??
    selectedFamilyBases[0]?.state_code ??
    "";
  const selectedIsDesonerated =
    primaryProfile?.is_desonerated ??
    selectedFamilyBases.find((base) => base.is_active)?.is_desonerated ??
    false;

  return (
    <div className="space-y-6">
      <WorkNav
        workId={work.id}
        workName={work.name}
        status={work.status}
        clientAgency={work.client_agency}
        bidNumber={work.bid_number}
        current="summary"
      />

      <MessageBanner type="success" message={query.success} />
      <MessageBanner type="error" message={query.error} />

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Subtotal</CardDescription><CardTitle>{formatCurrency(summary.subtotal)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>BDI basico</CardDescription><CardTitle>{formatPercent(summary.bdiPercentage)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Valor do BDI</CardDescription><CardTitle>{formatCurrency(summary.bdiAmount)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total final</CardDescription><CardTitle>{formatCurrency(summary.total)}</CardTitle></CardHeader></Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Itens orcamentarios</CardDescription><CardTitle>{summary.hydratedItems.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Documentos</CardDescription><CardTitle>{work.bid_documents.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Sugestoes pendentes</CardDescription><CardTitle>{pendingSuggestions.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Memorias importadas</CardDescription><CardTitle>{work.budget_item_memories.length}</CardTitle></CardHeader></Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Composicoes</CardDescription><CardTitle>{work.cost_compositions.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Fornecedores na base</CardDescription><CardTitle>{work.suppliers.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Cotacoes lancadas</CardDescription><CardTitle>{work.supplier_quotes.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Itens sem cotacao</CardDescription><CardTitle>{itemsWithoutQuotesCount}</CardTitle></CardHeader></Card>
      </section>

      <InconsistencyList issues={issues} />

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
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

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Bases de dados</CardTitle>
              <CardDescription>Escolha a base principal, ajuste UF e desoneracao e complemente a obra com bases auxiliares quando necessario.</CardDescription>
            </CardHeader>
            <CardContent>
              <WorkReferenceSetupForm
                workId={work.id}
                availableBases={availableBases}
                familyOptions={familyOptions}
                primaryProfile={primaryProfile}
                auxiliaryProfiles={auxiliaryProfiles}
                selectedFamilyKey={selectedFamilyKey}
                selectedBaseDate={selectedBaseDate}
                selectedStateCode={selectedStateCode}
                selectedIsDesonerated={selectedIsDesonerated}
                dateOptions={dateOptions}
                stateOptions={stateOptions}
              />
              <form action={updateWorkPrimaryReferenceAction} className="hidden">
                <input type="hidden" name="work_id" value={work.id} />
                <div className="space-y-2">
                  <Label htmlFor="primary_reference_base_id">Base oficial</Label>
                  <select
                    id="primary_reference_base_id"
                    name="primary_reference_base_id"
                    className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    defaultValue={work.primary_reference_base_id || ""}
                  >
                    <option value="">Sem base principal</option>
                    {referenceCatalog.bases
                      .filter((base) => base.scope === "custom" || base.is_published || base.is_active)
                      .map((base) => (
                        <option key={base.id} value={base.id}>
                          {base.source_system} • {base.name}
                          {base.version_label ? ` • ${base.version_label}` : ""}
                        </option>
                      ))}
                  </select>
                </div>
                <SubmitButton pendingLabel="Salvando base...">Salvar base principal</SubmitButton>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Atalhos operacionais</CardTitle>
              <CardDescription>Entre direto no modulo que ficou mais pesado nesta obra.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Link href={`/works/${work.id}/budget-items`} className="rounded-2xl border p-4 transition-colors hover:bg-muted/50">
                <p className="font-semibold">Orcamento e composicoes</p>
                <p className="mt-1 text-sm text-muted-foreground">Itens orcamentarios, composicoes, curva ABC e cotacoes.</p>
              </Link>
              <Link href={`/works/${work.id}/documents`} className="rounded-2xl border p-4 transition-colors hover:bg-muted/50">
                <p className="font-semibold">Documentos e importacoes</p>
                <p className="mt-1 text-sm text-muted-foreground">Uploads, importacao estruturada, extracao assistida e memorias.</p>
              </Link>
              <Link href="/suppliers" className="rounded-2xl border p-4 transition-colors hover:bg-muted/50">
                <p className="font-semibold">Base global de fornecedores</p>
                <p className="mt-1 text-sm text-muted-foreground">Cadastre e mantenha a base compartilhada entre obras.</p>
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Panorama rapido</CardTitle>
              <CardDescription>Leitura curta para saber onde a obra precisa de atencao.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex items-center justify-between rounded-2xl border p-3"><span>Documentos anexados</span><Badge variant="outline">{work.bid_documents.length}</Badge></div>
              <div className="flex items-center justify-between rounded-2xl border p-3"><span>Sugestoes aguardando revisao</span><Badge variant={pendingSuggestions.length > 0 ? "accent" : "secondary"}>{pendingSuggestions.length}</Badge></div>
              <div className="flex items-center justify-between rounded-2xl border p-3"><span>Memorias tecnicas vinculadas</span><Badge variant="outline">{work.budget_item_memories.length}</Badge></div>
              <div className="flex items-center justify-between rounded-2xl border p-3"><span>Itens sem cotacao</span><Badge variant={itemsWithoutQuotesCount > 0 ? "accent" : "secondary"}>{itemsWithoutQuotesCount}</Badge></div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
