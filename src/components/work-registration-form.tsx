import type { ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OfficialReferenceBase, Work, WorkReferenceProfile } from "@/types/domain";

const statuses = [
  { value: "em_analise", label: "Em analise" },
  { value: "em_orcamento", label: "Em orcamento" },
  { value: "proposta_final", label: "Proposta final" },
  { value: "arquivada", label: "Arquivada" },
];

const natures = ["Rodoviaria", "Pavimentacao urbana", "Edificacao", "Saneamento", "Infraestrutura", "Reforma"];
const states = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];
const projectSizes = [
  { value: "pequeno", label: "Pequeno" },
  { value: "medio", label: "Medio" },
  { value: "grande", label: "Grande" },
];

interface WorkRegistrationFormProps {
  action: (formData: FormData) => void | Promise<void>;
  submitLabel: string;
  pendingLabel: string;
  work?: Partial<Work> & { id?: string; work_reference_profiles?: WorkReferenceProfile[] };
  availableBases: OfficialReferenceBase[];
  hiddenFields?: Array<{ name: string; value: string }>;
  collapseAdvanced?: boolean;
}

function SectionIntro({ title, description }: { title: string; description?: string }) {
  return (
    <div className="space-y-1">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

function CollapsibleSection({
  title,
  defaultOpen,
  children,
}: {
  title: string;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden border-slate-200 shadow-sm">
      <details className="group" open={defaultOpen}>
        <summary className="flex cursor-pointer list-none items-center justify-between border-b bg-slate-50/80 px-5 py-4">
          <CardTitle className="text-base">{title}</CardTitle>
          <span className="text-xs font-medium text-muted-foreground group-open:hidden">Expandir</span>
          <span className="hidden text-xs font-medium text-muted-foreground group-open:inline">Recolher</span>
        </summary>
        <CardContent className="p-5">{children}</CardContent>
      </details>
    </Card>
  );
}

export function WorkRegistrationForm({
  action,
  submitLabel,
  pendingLabel,
  work,
  availableBases,
  hiddenFields = [],
  collapseAdvanced = false,
}: WorkRegistrationFormProps) {
  const settings = work?.settings ?? {};
  const visibleBases = availableBases.filter((base) => base.scope === "custom" || base.is_published || base.is_active);
  const primaryProfile = work?.work_reference_profiles?.find((profile) => profile.role === "primary");
  const auxiliaryProfiles = work?.work_reference_profiles?.filter((profile) => profile.role === "auxiliary") ?? [];
  const familyOptions = Array.from(new Map(visibleBases.map((base) => [base.family_key, { familyKey: base.family_key, label: base.source_system }])).values());
  const selectedFamilyKey = primaryProfile?.family_key ?? familyOptions[0]?.familyKey ?? "";
  const selectedFamilyBases = visibleBases.filter((base) => base.family_key === selectedFamilyKey);
  const dateOptions = Array.from(new Set(selectedFamilyBases.map((base) => base.base_date).filter((value): value is string => Boolean(value)))).sort((left, right) => right.localeCompare(left));
  const stateOptions = Array.from(new Set(selectedFamilyBases.map((base) => base.state_code).filter((value): value is string => Boolean(value))));
  const effectiveStates = stateOptions.length > 0 ? stateOptions : states;

  return (
    <form action={action} className="space-y-5">
      {work ? <input type="hidden" name="work_id" value={work.id} /> : null}
      {hiddenFields.map((field) => (
        <input key={field.name} type="hidden" name={field.name} value={field.value} />
      ))}

      <CollapsibleSection title="Dados Principais" defaultOpen>
        <div className="grid gap-5">
          <SectionIntro title="Identificacao da obra" description="Preencha o minimo necessario para reconhecer o projeto e localizar rapidamente a licitacao." />
          <div className="space-y-2">
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" placeholder="Insira o nome do projeto" defaultValue={work?.name ?? ""} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="status">Status do projeto</Label>
              <select id="status" name="status" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={work?.status ?? "em_analise"}>
                {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nature">Natureza da obra</Label>
              <select id="nature" name="nature" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={work?.nature ?? ""}>
                <option value="">Selecione</option>
                {natures.map((nature) => <option key={nature} value={nature}>{nature}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="state_code">UF</Label>
              <select id="state_code" name="state_code" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={work?.state_code ?? ""}>
                <option value="">Selecione a UF</option>
                {states.map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="city">Cidade</Label>
              <Input id="city" name="city" placeholder="Insira a cidade" defaultValue={work?.city ?? ""} />
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="unit_name">Unidade</Label><Input id="unit_name" name="unit_name" placeholder="Insira a unidade" defaultValue={work?.unit_name ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="proponent">Proponente</Label><Input id="proponent" name="proponent" placeholder="Insira o proponente" defaultValue={work?.proponent ?? ""} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-2"><Label htmlFor="client_agency">Orgao</Label><Input id="client_agency" name="client_agency" placeholder="Insira o orgao" defaultValue={work?.client_agency ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="bid_number">Numero do edital</Label><Input id="bid_number" name="bid_number" placeholder="Insira o numero do edital" defaultValue={work?.bid_number ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="base_date">Data-base da obra</Label><Input id="base_date" name="base_date" type="date" defaultValue={work?.base_date ?? ""} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-2"><Label htmlFor="highway">Rodovia</Label><Input id="highway" name="highway" placeholder="Insira a rodovia" defaultValue={work?.highway ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="stretch">Trecho</Label><Input id="stretch" name="stretch" placeholder="Insira o trecho" defaultValue={work?.stretch ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="substretch">Subtrecho</Label><Input id="substretch" name="substretch" placeholder="Insira o subtrecho" defaultValue={work?.substretch ?? ""} /></div>
          </div>
          <div className="space-y-2"><Label htmlFor="description">Objeto</Label><Textarea id="description" name="description" placeholder="Descreva o objeto" defaultValue={work?.description ?? ""} /></div>
          <SectionIntro title="Escopo e parametros" description="Aqui entram localizacao fisica, porte e prazo inicial para o orcamento." />
          <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr_0.8fr]">
            <div className="space-y-2">
              <Label>Porte da obra</Label>
              <div className="grid grid-cols-3 gap-2">
                {projectSizes.map((size) => (
                  <label key={size.value} className="flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium">
                    <input type="radio" name="project_size" value={size.value} defaultChecked={(work?.project_size ?? "") === size.value} />
                    {size.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2"><Label htmlFor="extension">Extensao</Label><Input id="extension" name="extension" type="number" step="0.01" defaultValue={work?.extension ? String(work.extension) : ""} /></div>
            <div className="space-y-2"><Label htmlFor="duration_months">Prazo (meses)</Label><Input id="duration_months" name="duration_months" type="number" min="0" defaultValue={work?.duration_months ? String(work.duration_months) : ""} /></div>
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="space-y-2"><Label htmlFor="monthly_hours">Horas trabalhadas por mes</Label><Input id="monthly_hours" name="monthly_hours" type="number" min="0" defaultValue={work?.monthly_hours ? String(work.monthly_hours) : ""} /></div>
            <label className="flex items-start gap-2 rounded-xl border px-4 py-3 text-sm font-medium lg:max-w-xs"><input type="checkbox" name="auto_generate_variable_installment" defaultChecked={work?.auto_generate_variable_installment ?? false} />Gerar automaticamente os valores da parcela variavel</label>
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Dados do Cliente" defaultOpen={!collapseAdvanced}>
        <div className="grid gap-5">
          <SectionIntro title="Contratante e endereco" description="Esses dados ajudam a identificar o cliente e reaproveitar informacoes em relatorios e documentos." />
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="client_name">Nome/Razao Social</Label><Input id="client_name" name="client_name" placeholder="Insira o nome/razao social" defaultValue={work?.client_name ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="client_document">CNPJ / CPF</Label><Input id="client_document" name="client_document" placeholder="Insira o CPF/CNPJ" defaultValue={work?.client_document ?? ""} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-2"><Label htmlFor="client_zipcode">CEP</Label><Input id="client_zipcode" name="client_zipcode" placeholder="Insira o CEP" defaultValue={work?.client_zipcode ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="client_state_code">UF</Label><select id="client_state_code" name="client_state_code" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={work?.client_state_code ?? ""}><option value="">Selecione a UF</option>{states.map((state) => <option key={state} value={state}>{state}</option>)}</select></div>
            <div className="space-y-2"><Label htmlFor="client_city">Cidade</Label><Input id="client_city" name="client_city" placeholder="Insira a cidade" defaultValue={work?.client_city ?? ""} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-2"><Label htmlFor="client_address">Endereco</Label><Input id="client_address" name="client_address" placeholder="Insira o endereco" defaultValue={work?.client_address ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="client_neighborhood">Bairro</Label><Input id="client_neighborhood" name="client_neighborhood" placeholder="Insira o bairro" defaultValue={work?.client_neighborhood ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="client_number">Numero</Label><Input id="client_number" name="client_number" placeholder="Insira o numero" defaultValue={work?.client_number ?? ""} /></div>
            <div className="space-y-2"><Label htmlFor="client_complement">Complemento</Label><Input id="client_complement" name="client_complement" placeholder="Insira o complemento" defaultValue={work?.client_complement ?? ""} /></div>
          </div>
          <div className="space-y-2"><Label htmlFor="client_notes">Informacoes complementares</Label><Input id="client_notes" name="client_notes" placeholder="Insira as informacoes complementares" defaultValue={work?.client_notes ?? ""} /></div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Bases de Dados" defaultOpen>
        <div className="grid gap-5">
          <div className="rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-700">Caso a base de dados nao esteja presente na lista, entre em contato com a equipe para avaliarmos a inclusao.</div>
          <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-2">
              <Label htmlFor="primary_family_key">Base de Dados Principal</Label>
              <select id="primary_family_key" name="primary_family_key" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={selectedFamilyKey}>
                <option value="">Selecione</option>
                {familyOptions.map((family) => <option key={family.familyKey} value={family.familyKey}>{family.label}</option>)}
              </select>
            </div>
            <label className="flex items-start gap-2 rounded-xl border px-4 py-3 text-sm font-medium lg:mt-7"><input type="checkbox" name="primary_is_desonerated" defaultChecked={primaryProfile?.is_desonerated ?? false} />Com Desoneracao</label>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="primary_base_date">Data Base</Label><select id="primary_base_date" name="primary_base_date" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={primaryProfile?.base_date ?? ""}><option value="">Selecione</option>{dateOptions.map((baseDate) => <option key={baseDate} value={baseDate}>{baseDate}</option>)}</select></div>
            <div className="space-y-2"><Label htmlFor="primary_state_code">UF</Label><select id="primary_state_code" name="primary_state_code" className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" defaultValue={primaryProfile?.state_code ?? ""}><option value="">Selecione a UF</option>{effectiveStates.map((state) => <option key={state} value={state}>{state}</option>)}</select></div>
          </div>
          <div className="space-y-2">
            <Label>Bases auxiliares</Label>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-2xl border border-slate-200 p-3">
              {visibleBases.map((base) => (
                <label key={base.id} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm hover:bg-slate-50">
                  <input type="checkbox" name="auxiliary_base_ids" value={base.id} defaultChecked={auxiliaryProfiles.some((profile) => profile.base_id === base.id)} />
                  <span className="space-y-1">
                    <span className="block font-medium text-slate-900">{base.source_system} - {base.name}</span>
                    <span className="block text-muted-foreground">{[base.base_date, base.state_code].filter(Boolean).join(" • ") || "Sem detalhes adicionais"}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Dados Gerais" defaultOpen={!collapseAdvanced}>
            <div className="grid gap-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="require_auxiliary_code" defaultChecked={Boolean(settings.require_auxiliary_code)} />Codigo auxiliar obrigatorio</label>
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="auto_generate_code" defaultChecked={settings.auto_generate_code === undefined ? true : Boolean(settings.auto_generate_code)} />Gerar codigo automatico</label>
            <div className="space-y-2 rounded-xl border p-4"><Label htmlFor="code_length">Tamanho do codigo</Label><Input id="code_length" name="code_length" type="number" min="1" defaultValue={String(settings.code_length ?? 4)} /></div>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="calculate_by_origin_only" defaultChecked={settings.calculate_by_origin_only === undefined ? true : Boolean(settings.calculate_by_origin_only)} />Calcular exclusivamente pela origem</label>
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="max_precision_calculation" defaultChecked={Boolean(settings.max_precision_calculation)} />Calcular com precisao maxima</label>
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="fic_fit_methodology" defaultChecked={settings.fic_fit_methodology === undefined ? true : Boolean(settings.fic_fit_methodology)} />Nova metodologia FIC / FIT</label>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="inputs_four_decimals" defaultChecked={settings.inputs_four_decimals === undefined ? true : Boolean(settings.inputs_four_decimals)} />Utilizar 4 casas decimais nos insumos</label>
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="transport_cost_enabled" defaultChecked={settings.transport_cost_enabled === undefined ? true : Boolean(settings.transport_cost_enabled)} />Custo de transporte</label>
            <label className="flex items-center gap-2 rounded-xl border p-4 text-sm"><input type="checkbox" name="sale_price_informed" defaultChecked={Boolean(settings.sale_price_informed)} />Preco de venda informado</label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-2"><Label htmlFor="bdi_item_pct">BDI por item</Label><Input id="bdi_item_pct" name="bdi_item_pct" type="number" step="0.01" defaultValue={String(settings.bdi_item_pct ?? 0)} /></div>
            <div className="space-y-2"><Label htmlFor="bdi_total_pct">BDI sobre o total</Label><Input id="bdi_total_pct" name="bdi_total_pct" type="number" step="0.01" defaultValue={String(settings.bdi_total_pct ?? 0)} /></div>
            <div className="space-y-2"><Label htmlFor="budget_levels">Niveis do orcamento</Label><Input id="budget_levels" name="budget_levels" type="number" min="1" max="5" defaultValue={String(settings.budget_levels ?? 5)} /></div>
            <div className="space-y-2"><Label htmlFor="temporary_save_minutes">Salvamento temporario (min)</Label><Input id="temporary_save_minutes" name="temporary_save_minutes" type="number" min="1" defaultValue={String(settings.temporary_save_minutes ?? 10)} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <div className="space-y-2" key={index}>
                <Label htmlFor={`budget_level_code_length_${index + 1}`}>Caracteres {index + 1}</Label>
                <Input id={`budget_level_code_length_${index + 1}`} name={`budget_level_code_length_${index + 1}`} type="number" min="1" defaultValue={String((Array.isArray(settings.budget_level_code_lengths) ? settings.budget_level_code_lengths[index] : 3) ?? 3)} />
              </div>
            ))}
          </div>
            </div>
      </CollapsibleSection>

      <SubmitButton pendingLabel={pendingLabel}>{submitLabel}</SubmitButton>
    </form>
  );
}
