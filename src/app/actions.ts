"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  extractBudgetItemSuggestionsFromPdf,
  extractBudgetItemSuggestionsFromSpreadsheet,
} from "@/lib/quantitative-extraction-v2";
import { parseOfficialReferenceSpreadsheet } from "@/lib/official-reference-import";
import { parseOfficialReferencePackage } from "@/lib/official-reference-package";
import {
  getBudgetParentCode,
  parseStructuredBidSpreadsheet,
  sortBudgetItemsForImport,
} from "@/lib/spreadsheet-structured-import";
import { extractSupportedBidDocumentsFromZipArrayBuffer, parseZipImport } from "@/lib/zip-import-parser";
import { createClient } from "@/lib/supabase/server";

const authSchema = z.object({
  email: z.string().email("Informe um e-mail valido."),
  password: z.string().min(6, "A senha precisa ter pelo menos 6 caracteres."),
});

const workSchema = z.object({
  name: z.string().min(3, "Informe o nome da obra."),
  client_agency: z.string().optional(),
  bid_number: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(["em_analise", "em_orcamento", "proposta_final", "arquivada"]),
  base_date: z.string().optional(),
  nature: z.string().optional(),
  state_code: z.string().optional(),
  city: z.string().optional(),
  unit_name: z.string().optional(),
  proponent: z.string().optional(),
  highway: z.string().optional(),
  stretch: z.string().optional(),
  substretch: z.string().optional(),
  project_size: z.string().optional(),
  extension: z.union([z.coerce.number().min(0), z.nan()]).optional(),
  duration_months: z.union([z.coerce.number().int().min(0), z.nan()]).optional(),
  monthly_hours: z.union([z.coerce.number().int().min(0), z.nan()]).optional(),
  auto_generate_variable_installment: z.boolean(),
  client_name: z.string().optional(),
  client_document: z.string().optional(),
  client_zipcode: z.string().optional(),
  client_state_code: z.string().optional(),
  client_city: z.string().optional(),
  client_address: z.string().optional(),
  client_neighborhood: z.string().optional(),
  client_number: z.string().optional(),
  client_complement: z.string().optional(),
  client_notes: z.string().optional(),
  indirect_cost_pct: z.coerce.number().min(0),
  risk_pct: z.coerce.number().min(0),
  taxes_pct: z.coerce.number().min(0),
  profit_pct: z.coerce.number().min(0),
});

const budgetItemSchema = z.object({
  work_id: z.string().uuid(),
  item_id: z.string().uuid().optional(),
  parent_id: z.string().uuid().optional().or(z.literal("")),
  code: z.string().optional(),
  reference_code: z.string().optional(),
  description: z.string().min(3),
  unit: z.string().optional(),
  quantity: z.coerce.number().min(0),
  unit_price: z.coerce.number().min(0),
  reference_source: z.string().optional(),
  reference_unit_price: z.coerce.number().min(0).optional(),
  real_unit_price: z.coerce.number().min(0).optional(),
  item_bdi_pct: z.coerce.number().min(0).optional(),
  composition_id: z.string().uuid().optional().or(z.literal("")),
  official_reference_composition_id: z.string().uuid().optional().or(z.literal("")),
});

interface BudgetItemHierarchyRecord {
  id: string;
  parent_id: string | null;
}

const compositionSchema = z.object({
  work_id: z.string().uuid(),
  code: z.string().optional(),
  name: z.string().min(3),
  unit: z.string().optional(),
  notes: z.string().optional(),
});

const compositionInputSchema = z.object({
  composition_id: z.string().uuid(),
  description: z.string().min(2),
  unit: z.string().optional(),
  quantity: z.coerce.number().min(0),
  unit_cost: z.coerce.number().min(0),
});

const supplierSchema = z.object({
  work_id: z.string().uuid().optional(),
  supplier_id: z.string().uuid().optional(),
  return_path: z.string().min(1).optional(),
  name: z.string().min(2, "Informe o nome do fornecedor."),
  contact_name: z.string().optional(),
  email: z.union([z.string().email("Informe um e-mail valido."), z.literal(""), z.undefined()]),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

const supplierQuoteSchema = z.object({
  work_id: z.string().uuid(),
  quote_id: z.string().uuid().optional(),
  budget_item_id: z.string().uuid(),
  supplier_id: z.string().uuid(),
  description: z.string().min(3, "Descreva a cotacao."),
  unit_price: z.coerce.number().positive("Informe um preco unitario maior que zero."),
  lead_time_days: z.union([z.coerce.number().int().min(0), z.nan()]).optional(),
});

const workImportReviewSchema = workSchema.extend({
  import_id: z.string().uuid(),
});

const extractSuggestionsSchema = z.object({
  work_id: z.string().uuid(),
  document_ids: z.array(z.string().uuid()).min(1, "Selecione pelo menos um documento."),
});

const optionalIndexSchema = z.preprocess((value) => {
  if (value === "" || value === null || value === undefined) {
    return undefined;
  }

  return value;
}, z.coerce.number().int().min(0).optional());

const spreadsheetImportSchema = z.object({
  work_id: z.string().uuid(),
  document_id: z.string().optional(),
  sheet_name: z.string().optional(),
  use_ai: z.boolean().optional(),
  header_row_index: optionalIndexSchema,
  skip_group_rows: z.boolean().optional(),
  item_code_index: optionalIndexSchema,
  reference_code_index: optionalIndexSchema,
  reference_source_index: optionalIndexSchema,
  description_index: optionalIndexSchema,
  unit_index: optionalIndexSchema,
  quantity_index: optionalIndexSchema,
  unit_price_index: optionalIndexSchema,
  ignore_from_index: optionalIndexSchema,
});

const officialReferenceBaseSchema = z.object({
  name: z.string().min(3, "Informe o nome da base oficial."),
  source_system: z.string().min(2, "Informe a sigla ou nome da base."),
  version_label: z.string().optional(),
  base_date: z.string().optional(),
  notes: z.string().optional(),
});

const importOfficialCompositionSchema = z.object({
  work_id: z.string().uuid(),
  official_reference_composition_id: z.string().uuid(),
});

const officialReferenceBaseStatusSchema = z.object({
  base_id: z.string().uuid(),
  is_published: z.union([z.literal("true"), z.literal("false")]),
  is_active: z.union([z.literal("true"), z.literal("false")]),
});

const deleteOfficialReferenceBaseSchema = z.object({
  base_id: z.string().uuid(),
});

const workReferenceSetupSchema = z.object({
  work_id: z.string().uuid(),
  primary_family_key: z.string().min(1, "Selecione a base principal."),
  primary_base_date: z.string().optional(),
  primary_state_code: z.string().optional(),
  primary_is_desonerated: z.boolean(),
  auxiliary_base_ids: z.array(z.string().uuid()).optional().default([]),
});

const suggestionActionSchema = z.object({
  work_id: z.string().uuid(),
  suggestion_id: z.string().uuid(),
});

const suggestionReviewSchema = z.object({
  work_id: z.string().uuid(),
  suggestion_id: z.string().uuid(),
  code: z.string().optional(),
  description: z.string().min(3, "Informe uma descricao valida para a sugestao."),
  unit: z.string().optional(),
  quantity: z.coerce.number().positive("Informe uma quantidade maior que zero."),
});

const bulkSuggestionActionSchema = z.object({
  work_id: z.string().uuid(),
  suggestion_ids: z.array(z.string().uuid()).min(1, "Selecione pelo menos uma sugestao."),
});

function withQuery(path: string, key: "error" | "success", message: string) {
  return `${path}?${key}=${encodeURIComponent(message)}`;
}

function getFriendlyErrorMessage(error: unknown) {
  if (error instanceof Error) {
    if (
      error.message.includes("ECONNREFUSED") ||
      error.message.includes("fetch failed") ||
      error.message.includes("Failed to fetch")
    ) {
      return "Nao foi possivel conectar ao Supabase. Verifique o .env.local e se o Supabase local esta em execucao.";
    }

    return error.message;
  }

  return "Ocorreu um erro inesperado.";
}

function getDatabaseErrorMessage(message: string) {
  if (message.includes("Could not find the '") && message.includes("' column of")) {
    return `O banco respondeu com coluna ausente: ${message}`;
  }

  if (message.includes("schema cache") || message.includes("Could not find the table")) {
    return "O banco ainda nao foi inicializado com as migrations do projeto. Aplique a migration inicial no Supabase.";
  }

  return message;
}

function sanitizeStorageFileName(fileName: string) {
  const normalized = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return normalized || "edital.pdf";
}

function normalizeFamilyKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "custom";
}

function checkboxValue(formData: FormData, key: string) {
  return formData.get(key) === "on";
}

function normalizeOptionalNumber(value: number | undefined) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }

  return value;
}

function buildWorkSettings(formData: FormData) {
  const budgetLevelCodeLengths = Array.from({ length: 5 }, (_, index) => {
    const rawValue = formData.get(`budget_level_code_length_${index + 1}`);
    const numericValue = Number(rawValue ?? 0);
    return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 3;
  });

  return {
    require_auxiliary_code: checkboxValue(formData, "require_auxiliary_code"),
    auto_generate_code: checkboxValue(formData, "auto_generate_code"),
    code_length: Number(formData.get("code_length") ?? 4) || 4,
    calculate_by_origin_only: checkboxValue(formData, "calculate_by_origin_only"),
    max_precision_calculation: checkboxValue(formData, "max_precision_calculation"),
    fic_fit_methodology: checkboxValue(formData, "fic_fit_methodology"),
    inputs_four_decimals: checkboxValue(formData, "inputs_four_decimals"),
    custom_input_field_1: String(formData.get("custom_input_field_1") ?? "").trim() || null,
    custom_input_field_2: String(formData.get("custom_input_field_2") ?? "").trim() || null,
    custom_input_field_3: String(formData.get("custom_input_field_3") ?? "").trim() || null,
    composition_four_decimals: checkboxValue(formData, "composition_four_decimals"),
    auxiliary_composition_four_decimals: checkboxValue(formData, "auxiliary_composition_four_decimals"),
    round_composition_values: checkboxValue(formData, "round_composition_values"),
    sale_price_informed: checkboxValue(formData, "sale_price_informed"),
    bdi_item_pct: Number(formData.get("bdi_item_pct") ?? 0) || 0,
    bdi_total_pct: Number(formData.get("bdi_total_pct") ?? 0) || 0,
    bdi_on_charges: checkboxValue(formData, "bdi_on_charges"),
    heavy_construction_dnit: checkboxValue(formData, "heavy_construction_dnit"),
    use_k_labor: checkboxValue(formData, "use_k_labor"),
    base_salary: Number(formData.get("base_salary") ?? 0) || 0,
    team_production: String(formData.get("team_production") ?? "").trim() || null,
    charges_on_total: checkboxValue(formData, "charges_on_total"),
    charges_1_pct: Number(formData.get("charges_1_pct") ?? 0) || 0,
    charges_2_pct: Number(formData.get("charges_2_pct") ?? 0) || 0,
    equipment_productive_depreciation: checkboxValue(formData, "equipment_productive_depreciation"),
    equipment_productive_maintenance: checkboxValue(formData, "equipment_productive_maintenance"),
    equipment_productive_labor: checkboxValue(formData, "equipment_productive_labor"),
    equipment_productive_material: checkboxValue(formData, "equipment_productive_material"),
    equipment_productive_taxes: checkboxValue(formData, "equipment_productive_taxes"),
    equipment_productive_interest: checkboxValue(formData, "equipment_productive_interest"),
    equipment_unproductive_depreciation: checkboxValue(formData, "equipment_unproductive_depreciation"),
    equipment_unproductive_maintenance: checkboxValue(formData, "equipment_unproductive_maintenance"),
    equipment_unproductive_labor: checkboxValue(formData, "equipment_unproductive_labor"),
    equipment_unproductive_material: checkboxValue(formData, "equipment_unproductive_material"),
    equipment_unproductive_taxes: checkboxValue(formData, "equipment_unproductive_taxes"),
    equipment_unproductive_interest: checkboxValue(formData, "equipment_unproductive_interest"),
    calculate_average_investment_taxes: checkboxValue(formData, "calculate_average_investment_taxes"),
    calculate_average_investment_interest: checkboxValue(formData, "calculate_average_investment_interest"),
    transport_cost_enabled: checkboxValue(formData, "transport_cost_enabled"),
    budget_levels: Number(formData.get("budget_levels") ?? 5) || 5,
    budget_level_code_lengths: budgetLevelCodeLengths,
    temporary_save_minutes: Number(formData.get("temporary_save_minutes") ?? 10) || 10,
    custom_budget_column_1: String(formData.get("custom_budget_column_1") ?? "").trim() || null,
    custom_budget_column_2: String(formData.get("custom_budget_column_2") ?? "").trim() || null,
    custom_budget_column_3: String(formData.get("custom_budget_column_3") ?? "").trim() || null,
  };
}

function isSupportedBidDocument(file: File) {
  const normalizedName = file.name.toLowerCase();
  const allowedExtensions = [".pdf", ".xlsx", ".xls", ".csv"];
  const allowedMimeTypes = new Set([
    "application/pdf",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "application/csv",
  ]);

  return (
    allowedExtensions.some((extension) => normalizedName.endsWith(extension)) ||
    allowedMimeTypes.has(file.type)
  );
}

function isPdfDocument(fileName: string, mimeType?: string | null) {
  return fileName.toLowerCase().endsWith(".pdf") || mimeType === "application/pdf";
}

function isSpreadsheetDocument(fileName: string, mimeType?: string | null) {
  const normalizedName = fileName.toLowerCase();

  return (
    normalizedName.endsWith(".xlsx") ||
    normalizedName.endsWith(".xls") ||
    normalizedName.endsWith(".csv") ||
    mimeType === "application/vnd.ms-excel" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType === "text/csv" ||
    mimeType === "application/csv"
  );
}

function isZipDocument(fileName: string, mimeType?: string | null) {
  return fileName.toLowerCase().endsWith(".zip") || mimeType === "application/zip";
}

function isSpreadsheetUploadDocument(document: { file_name: string; mime_type?: string | null }) {
  return isSpreadsheetDocument(document.file_name, document.mime_type);
}

async function getRequiredUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return { supabase, user };
}

function itemUsesManualPrice(item: { composition_id?: string | null; unit_price?: number }) {
  return !item.composition_id && Number(item.unit_price ?? 0) > 0;
}

function buildStructuredImportEmptyMessage(
  importResult: Awaited<ReturnType<typeof parseStructuredBidSpreadsheet>>,
  selectedSheetName?: string | null,
  mapping?: {
    descriptionIndex: number | null;
    quantityIndex: number | null;
    unitIndex: number | null;
    itemCodeIndex: number | null;
    referenceCodeIndex: number | null;
    referenceSourceIndex: number | null;
    unitPriceIndex: number | null;
  } | null,
) {
  const selectedAnalysis =
    importResult.sheetAnalyses.find((analysis) => analysis.sheetName === selectedSheetName) ??
    importResult.sheetAnalyses[0] ??
    null;

  if (!selectedAnalysis) {
    return "Nenhum item orcamentario valido foi identificado com o mapeamento atual. Revise a aba, o cabecalho e as colunas antes de importar.";
  }

  const details = [
    `aba ${selectedAnalysis.sheetName}`,
    `${selectedAnalysis.itemCount} linha(s) candidata(s)`,
    importResult.importDiagnostics
      ? `${importResult.importDiagnostics.importedRows} linha(s) importavel(is), ${importResult.importDiagnostics.skippedGroupRows} descartada(s) como grupo/resumo, ${importResult.importDiagnostics.skippedMissingDescriptionRows} sem descricao`
      : null,
    mapping
      ? `mapeamento desc=${mapping.descriptionIndex ?? "-"}, qtd=${mapping.quantityIndex ?? "-"}, un=${mapping.unitIndex ?? "-"}, item=${mapping.itemCodeIndex ?? "-"}, ref=${mapping.referenceCodeIndex ?? "-"}, fonte=${mapping.referenceSourceIndex ?? "-"}, preco=${mapping.unitPriceIndex ?? "-"}`
      : null,
    selectedAnalysis.classification === "budget_summary" ? "classificada como resumo" : null,
    selectedAnalysis.reasons[0] ?? null,
  ]
    .filter(Boolean)
    .join(" - ");

  return `Nenhum item orcamentario valido foi identificado com o mapeamento atual. Revise a aba, o cabecalho e as colunas antes de importar. Diagnostico: ${details}.`;
}

function wouldCreateCycle(
  itemId: string,
  parentId: string | null,
  items: BudgetItemHierarchyRecord[],
) {
  if (!parentId) return false;
  if (itemId === parentId) return true;

  const parentMap = new Map(items.map((item) => [item.id, item.parent_id]));
  let currentParent: string | null = parentId;
  const visited = new Set<string>();

  while (currentParent) {
    if (currentParent === itemId) {
      return true;
    }

    if (visited.has(currentParent)) {
      return true;
    }

    visited.add(currentParent);

    currentParent = parentMap.get(currentParent) ?? null;
  }

  return false;
}

export async function signInAction(formData: FormData) {
  const parsed = authSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    redirect(withQuery("/login", "error", parsed.error.issues[0]?.message ?? "Credenciais invalidas."));
  }

  let signInError: string | null = null;

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    signInError = error?.message ?? null;
  } catch (error) {
    redirect(withQuery("/login", "error", getFriendlyErrorMessage(error)));
  }

  if (signInError) {
    redirect(withQuery("/login", "error", signInError));
  }

  redirect(withQuery("/dashboard", "success", "Login realizado com sucesso."));
}

export async function signUpAction(formData: FormData) {
  const parsed = authSchema
    .extend({
      full_name: z.string().min(3, "Informe seu nome."),
    })
    .safeParse({
      full_name: formData.get("full_name"),
      email: formData.get("email"),
      password: formData.get("password"),
    });

  if (!parsed.success) {
    redirect(withQuery("/register", "error", parsed.error.issues[0]?.message ?? "Dados invalidos."));
  }

  let signUpError: string | null = null;

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: {
          full_name: parsed.data.full_name,
        },
      },
    });

    signUpError = error?.message ?? null;
  } catch (error) {
    redirect(withQuery("/register", "error", getFriendlyErrorMessage(error)));
  }

  if (signUpError) {
    redirect(withQuery("/register", "error", signUpError));
  }

  redirect(withQuery("/login", "success", "Conta criada. Entre para acessar o sistema."));
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createWorkAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();

  const parsed = workSchema.safeParse({
    name: formData.get("name"),
    client_agency: formData.get("client_agency"),
    bid_number: formData.get("bid_number"),
    description: formData.get("description"),
    status: formData.get("status") ?? "em_analise",
    base_date: formData.get("base_date"),
    nature: formData.get("nature"),
    state_code: formData.get("state_code"),
    city: formData.get("city"),
    unit_name: formData.get("unit_name"),
    proponent: formData.get("proponent"),
    highway: formData.get("highway"),
    stretch: formData.get("stretch"),
    substretch: formData.get("substretch"),
    project_size: formData.get("project_size"),
    extension: formData.get("extension"),
    duration_months: formData.get("duration_months"),
    monthly_hours: formData.get("monthly_hours"),
    auto_generate_variable_installment: checkboxValue(formData, "auto_generate_variable_installment"),
    client_name: formData.get("client_name"),
    client_document: formData.get("client_document"),
    client_zipcode: formData.get("client_zipcode"),
    client_state_code: formData.get("client_state_code"),
    client_city: formData.get("client_city"),
    client_address: formData.get("client_address"),
    client_neighborhood: formData.get("client_neighborhood"),
    client_number: formData.get("client_number"),
    client_complement: formData.get("client_complement"),
    client_notes: formData.get("client_notes"),
    indirect_cost_pct: formData.get("indirect_cost_pct") ?? 0,
    risk_pct: formData.get("risk_pct") ?? 0,
    taxes_pct: formData.get("taxes_pct") ?? 0,
    profit_pct: formData.get("profit_pct") ?? 0,
  });

  if (!parsed.success) {
    redirect(withQuery("/works", "error", parsed.error.issues[0]?.message ?? "Nao foi possivel criar a obra."));
  }

  const { data: insertedWork, error } = await supabase.from("works").insert({
    ...parsed.data,
    owner_id: user.id,
    base_date: parsed.data.base_date || null,
    client_agency: parsed.data.client_agency || null,
    bid_number: parsed.data.bid_number || null,
    description: parsed.data.description || null,
    nature: parsed.data.nature || null,
    state_code: parsed.data.state_code || null,
    city: parsed.data.city || null,
    unit_name: parsed.data.unit_name || null,
    proponent: parsed.data.proponent || null,
    highway: parsed.data.highway || null,
    stretch: parsed.data.stretch || null,
    substretch: parsed.data.substretch || null,
    project_size: parsed.data.project_size || null,
    extension: normalizeOptionalNumber(parsed.data.extension),
    duration_months: normalizeOptionalNumber(parsed.data.duration_months),
    monthly_hours: normalizeOptionalNumber(parsed.data.monthly_hours),
    client_name: parsed.data.client_name || null,
    client_document: parsed.data.client_document || null,
    client_zipcode: parsed.data.client_zipcode || null,
    client_state_code: parsed.data.client_state_code || null,
    client_city: parsed.data.client_city || null,
    client_address: parsed.data.client_address || null,
    client_neighborhood: parsed.data.client_neighborhood || null,
    client_number: parsed.data.client_number || null,
    client_complement: parsed.data.client_complement || null,
    client_notes: parsed.data.client_notes || null,
    settings: buildWorkSettings(formData),
  }).select("id").single();

  if (error) {
    redirect(withQuery("/works", "error", getDatabaseErrorMessage(error.message)));
  }

  const primaryFamilyKey = String(formData.get("primary_family_key") ?? "").trim();

  if (insertedWork && primaryFamilyKey) {
    const referenceError = await saveWorkReferenceProfiles({
      supabase,
      userId: user.id,
      workId: insertedWork.id,
      primaryFamilyKey,
      primaryBaseDate: String(formData.get("primary_base_date") ?? "").trim() || undefined,
      primaryStateCode: String(formData.get("primary_state_code") ?? "").trim() || undefined,
      primaryIsDesonerated: checkboxValue(formData, "primary_is_desonerated"),
      auxiliaryBaseIds: formData.getAll("auxiliary_base_ids").map(String),
    });

    if (referenceError) {
      redirect(withQuery("/works", "error", referenceError));
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/works");
  redirect(withQuery("/works", "success", "Obra criada com sucesso."));
}

export async function createWorkImportAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const file = formData.get("file");

  if (!(file instanceof File) || file.size === 0) {
    redirect(withQuery("/works", "error", "Selecione um arquivo ZIP para importar."));
  }

  if (!file.name.toLowerCase().endsWith(".zip")) {
    redirect(withQuery("/works", "error", "Somente arquivos ZIP sao aceitos na importacao."));
  }

  let parsedImport;

  try {
    parsedImport = await parseZipImport(file);
  } catch {
    redirect(withQuery("/works", "error", "Nao foi possivel processar o ZIP informado."));
  }

  const safeFileName = sanitizeStorageFileName(file.name);
  const storagePath = `${user.id}/work-imports/${Date.now()}-${safeFileName}`;
  const { error: uploadError } = await supabase.storage.from("bid-documents").upload(storagePath, file, {
    contentType: file.type || "application/zip",
    upsert: false,
  });

  if (uploadError) {
    redirect(withQuery("/works", "error", getDatabaseErrorMessage(uploadError.message)));
  }

  const { data, error } = await supabase
    .from("work_imports")
    .insert({
      owner_id: user.id,
      source_file_name: file.name,
      source_file_size: file.size,
      source_storage_path: storagePath,
      extracted_name: parsedImport.extracted_name,
      extracted_client_agency: parsedImport.extracted_client_agency,
      extracted_bid_number: parsedImport.extracted_bid_number,
      extracted_description: parsedImport.extracted_description,
      extracted_base_date: parsedImport.extracted_base_date,
      extracted_reference: parsedImport.extracted_reference,
      extracted_summary: parsedImport.extracted_summary,
      detected_files: parsedImport.detected_files,
    })
    .select("id")
    .single();

  if (error) {
    redirect(withQuery("/works", "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/works");
  redirect(`/works/imports/${data.id}`);
}

export async function createWorkFromImportAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = workImportReviewSchema.safeParse({
    import_id: formData.get("import_id"),
    name: formData.get("name"),
    client_agency: formData.get("client_agency"),
    bid_number: formData.get("bid_number"),
    description: formData.get("description"),
    base_date: formData.get("base_date"),
    status: formData.get("status") ?? "em_analise",
    nature: formData.get("nature"),
    state_code: formData.get("state_code"),
    city: formData.get("city"),
    unit_name: formData.get("unit_name"),
    proponent: formData.get("proponent"),
    highway: formData.get("highway"),
    stretch: formData.get("stretch"),
    substretch: formData.get("substretch"),
    project_size: formData.get("project_size"),
    extension: formData.get("extension"),
    duration_months: formData.get("duration_months"),
    monthly_hours: formData.get("monthly_hours"),
    auto_generate_variable_installment: checkboxValue(formData, "auto_generate_variable_installment"),
    client_name: formData.get("client_name"),
    client_document: formData.get("client_document"),
    client_zipcode: formData.get("client_zipcode"),
    client_state_code: formData.get("client_state_code"),
    client_city: formData.get("client_city"),
    client_address: formData.get("client_address"),
    client_neighborhood: formData.get("client_neighborhood"),
    client_number: formData.get("client_number"),
    client_complement: formData.get("client_complement"),
    client_notes: formData.get("client_notes"),
    indirect_cost_pct: formData.get("indirect_cost_pct") ?? 0,
    risk_pct: formData.get("risk_pct") ?? 0,
    taxes_pct: formData.get("taxes_pct") ?? 0,
    profit_pct: formData.get("profit_pct") ?? 0,
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/imports/${formData.get("import_id")}`, "error", parsed.error.issues[0]?.message ?? "Revise os dados da importacao."));
  }

  const { import_id, ...workData } = parsed.data;
  const { data: workImportRecord, error: workImportError } = await supabase
    .from("work_imports")
    .select("id, source_file_name, source_storage_path")
    .eq("id", import_id)
    .maybeSingle();

  if (workImportError || !workImportRecord) {
    redirect(withQuery(`/works/imports/${import_id}`, "error", "Importacao ZIP nao encontrada para criacao da obra."));
  }

  const { data: insertedWork, error } = await supabase.from("works").insert({
    owner_id: user.id,
    ...workData,
    base_date: workData.base_date || null,
    client_agency: workData.client_agency || null,
    bid_number: workData.bid_number || null,
    description: workData.description || null,
    nature: workData.nature || null,
    state_code: workData.state_code || null,
    city: workData.city || null,
    unit_name: workData.unit_name || null,
    proponent: workData.proponent || null,
    highway: workData.highway || null,
    stretch: workData.stretch || null,
    substretch: workData.substretch || null,
    project_size: workData.project_size || null,
    extension: normalizeOptionalNumber(workData.extension),
    duration_months: normalizeOptionalNumber(workData.duration_months),
    monthly_hours: normalizeOptionalNumber(workData.monthly_hours),
    client_name: workData.client_name || null,
    client_document: workData.client_document || null,
    client_zipcode: workData.client_zipcode || null,
    client_state_code: workData.client_state_code || null,
    client_city: workData.client_city || null,
    client_address: workData.client_address || null,
    client_neighborhood: workData.client_neighborhood || null,
    client_number: workData.client_number || null,
    client_complement: workData.client_complement || null,
    client_notes: workData.client_notes || null,
    settings: buildWorkSettings(formData),
  }).select("id").single();

  if (error) {
    redirect(withQuery(`/works/imports/${import_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  const primaryFamilyKey = String(formData.get("primary_family_key") ?? "").trim();

  if (insertedWork && primaryFamilyKey) {
    const referenceError = await saveWorkReferenceProfiles({
      supabase,
        userId: user.id,
        workId: insertedWork.id,
        primaryFamilyKey,
      primaryBaseDate: String(formData.get("primary_base_date") ?? "").trim() || undefined,
      primaryStateCode: String(formData.get("primary_state_code") ?? "").trim() || undefined,
      primaryIsDesonerated: checkboxValue(formData, "primary_is_desonerated"),
      auxiliaryBaseIds: formData.getAll("auxiliary_base_ids").map(String),
    });

    if (referenceError) {
      redirect(withQuery(`/works/imports/${import_id}`, "error", referenceError));
    }
  }

  if (workImportRecord.source_storage_path) {
    const { data: zipFile, error: zipDownloadError } = await supabase.storage
      .from("bid-documents")
      .download(workImportRecord.source_storage_path);

    if (zipDownloadError || !zipFile) {
      redirect(withQuery(`/works/imports/${import_id}`, "error", "A obra foi criada, mas nao foi possivel recuperar o ZIP para anexar os documentos."));
    }

    const extractedDocuments = await extractSupportedBidDocumentsFromZipArrayBuffer(await zipFile.arrayBuffer());

    for (const [index, document] of extractedDocuments.entries()) {
      const safeDocumentName = sanitizeStorageFileName(document.file_name.split("/").pop() ?? document.file_name);
      const documentStoragePath = `${user.id}/${insertedWork.id}/imported/${Date.now()}-${index}-${safeDocumentName}`;
      const fileBuffer = Buffer.from(document.data);

      const { error: uploadDocumentError } = await supabase.storage
        .from("bid-documents")
        .upload(documentStoragePath, fileBuffer, {
          contentType: document.mime_type,
          upsert: false,
        });

      if (uploadDocumentError) {
        redirect(withQuery(`/works/imports/${import_id}`, "error", `A obra foi criada, mas falhou ao anexar ${document.file_name} nos documentos.`));
      }

      const { error: insertDocumentError } = await supabase.from("bid_documents").insert({
        work_id: insertedWork.id,
        owner_id: user.id,
        file_name: document.file_name,
        storage_path: documentStoragePath,
        file_size: document.size,
        mime_type: document.mime_type,
        extracted_summary: "Arquivo importado automaticamente do pacote ZIP da obra.",
      });

      if (insertDocumentError) {
        redirect(withQuery(`/works/imports/${import_id}`, "error", getDatabaseErrorMessage(insertDocumentError.message)));
      }
    }
  }

  const { error: importError } = await supabase
    .from("work_imports")
    .update({ status: "approved" })
    .eq("id", import_id);

  if (importError) {
    redirect(withQuery(`/works/imports/${import_id}`, "error", getDatabaseErrorMessage(importError.message)));
  }

  revalidatePath("/works");
  redirect(withQuery("/works", "success", "Obra criada a partir da importacao ZIP."));
}

export async function discardWorkImportAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const importId = z.string().uuid().parse(formData.get("import_id"));

  const { error } = await supabase
    .from("work_imports")
    .update({ status: "discarded" })
    .eq("id", importId);

  if (error) {
    redirect(withQuery(`/works/imports/${importId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/works");
  redirect(withQuery("/works", "success", "Importacao descartada."));
}

export async function updateWorkAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const parsed = workSchema.safeParse({
    name: formData.get("name"),
    client_agency: formData.get("client_agency"),
    bid_number: formData.get("bid_number"),
    description: formData.get("description"),
    status: formData.get("status"),
    base_date: formData.get("base_date"),
    nature: formData.get("nature"),
    state_code: formData.get("state_code"),
    city: formData.get("city"),
    unit_name: formData.get("unit_name"),
    proponent: formData.get("proponent"),
    highway: formData.get("highway"),
    stretch: formData.get("stretch"),
    substretch: formData.get("substretch"),
    project_size: formData.get("project_size"),
    extension: formData.get("extension"),
    duration_months: formData.get("duration_months"),
    monthly_hours: formData.get("monthly_hours"),
    auto_generate_variable_installment: checkboxValue(formData, "auto_generate_variable_installment"),
    client_name: formData.get("client_name"),
    client_document: formData.get("client_document"),
    client_zipcode: formData.get("client_zipcode"),
    client_state_code: formData.get("client_state_code"),
    client_city: formData.get("client_city"),
    client_address: formData.get("client_address"),
    client_neighborhood: formData.get("client_neighborhood"),
    client_number: formData.get("client_number"),
    client_complement: formData.get("client_complement"),
    client_notes: formData.get("client_notes"),
    indirect_cost_pct: formData.get("indirect_cost_pct") ?? 0,
    risk_pct: formData.get("risk_pct") ?? 0,
    taxes_pct: formData.get("taxes_pct") ?? 0,
    profit_pct: formData.get("profit_pct") ?? 0,
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${workId}`, "error", parsed.error.issues[0]?.message ?? "Nao foi possivel atualizar a obra."));
  }

  const { error } = await supabase
    .from("works")
    .update({
      ...parsed.data,
      base_date: parsed.data.base_date || null,
      client_agency: parsed.data.client_agency || null,
      bid_number: parsed.data.bid_number || null,
      description: parsed.data.description || null,
      nature: parsed.data.nature || null,
      state_code: parsed.data.state_code || null,
      city: parsed.data.city || null,
      unit_name: parsed.data.unit_name || null,
      proponent: parsed.data.proponent || null,
      highway: parsed.data.highway || null,
      stretch: parsed.data.stretch || null,
      substretch: parsed.data.substretch || null,
      project_size: parsed.data.project_size || null,
      extension: normalizeOptionalNumber(parsed.data.extension),
      duration_months: normalizeOptionalNumber(parsed.data.duration_months),
      monthly_hours: normalizeOptionalNumber(parsed.data.monthly_hours),
      client_name: parsed.data.client_name || null,
      client_document: parsed.data.client_document || null,
      client_zipcode: parsed.data.client_zipcode || null,
      client_state_code: parsed.data.client_state_code || null,
      client_city: parsed.data.client_city || null,
      client_address: parsed.data.client_address || null,
      client_neighborhood: parsed.data.client_neighborhood || null,
      client_number: parsed.data.client_number || null,
      client_complement: parsed.data.client_complement || null,
      client_notes: parsed.data.client_notes || null,
      settings: buildWorkSettings(formData),
    })
    .eq("id", workId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/dashboard");
  revalidatePath("/works");
  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Obra atualizada."));
}

export async function createOfficialReferenceBaseAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = officialReferenceBaseSchema.safeParse({
    name: formData.get("name"),
    source_system: formData.get("source_system"),
    version_label: formData.get("version_label"),
    base_date: formData.get("base_date"),
    notes: formData.get("notes"),
  });

  if (!parsed.success) {
    redirect(withQuery("/references", "error", parsed.error.issues[0]?.message ?? "Base oficial invalida."));
  }

  const file = formData.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;

  if (upload && !isSpreadsheetDocument(upload.name, upload.type) && !isZipDocument(upload.name, upload.type)) {
    redirect(withQuery("/references", "error", "Envie uma planilha XLSX/XLS/CSV ou um pacote ZIP oficial para importar a base."));
  }

  let packageImport:
    | Awaited<ReturnType<typeof parseOfficialReferencePackage>>
    | null = null;
  let parsedCompositions: ReturnType<typeof parseOfficialReferenceSpreadsheet> = [];

  if (upload) {
    const buffer = await upload.arrayBuffer();

    if (isZipDocument(upload.name, upload.type)) {
      packageImport = await parseOfficialReferencePackage(buffer, upload.name);
      parsedCompositions = packageImport.compositions;
    } else {
      parsedCompositions = parseOfficialReferenceSpreadsheet(buffer);
    }
  }

  const { data: base, error: baseError } = await supabase
    .from("official_reference_bases")
    .insert({
      owner_id: user.id,
      scope: "custom",
      family_key: packageImport?.familyKey || normalizeFamilyKey(parsed.data.source_system),
      name: parsed.data.name,
      source_system: packageImport?.sourceSystem || parsed.data.source_system,
      version_label: packageImport?.versionLabel || parsed.data.version_label || null,
      competence: packageImport?.competence || null,
      revision_label: packageImport?.revisionLabel || null,
      source_format: packageImport?.sourceFormat || (upload ? (isZipDocument(upload.name, upload.type) ? "zip" : "spreadsheet") : null),
      source_url: null,
      package_file_name: packageImport?.packageFileName || null,
      package_metadata: packageImport?.packageMetadata || {},
      base_date: parsed.data.base_date || null,
      notes: parsed.data.notes || null,
      is_published: false,
      is_active: false,
    })
    .select("*")
    .single();

  if (baseError || !base) {
    redirect(withQuery("/references", "error", getDatabaseErrorMessage(baseError?.message ?? "Nao foi possivel criar a base oficial.")));
  }

  let importedCount = 0;

  if (upload) {
    if (parsedCompositions.length === 0) {
      revalidatePath("/references");
      redirect(
        withQuery(
          "/references",
          "success",
          packageImport
            ? "Base oficial criada e o pacote ZIP foi catalogado. Nenhuma planilha estruturada foi encontrada para importar composicoes automaticamente."
            : "Base oficial criada, mas a planilha nao trouxe composicoes suficientes para importacao automatica.",
        ),
      );
    }

    const { error: insertError } = await supabase.from("official_reference_compositions").insert(
      parsedCompositions.map((composition) => ({
        base_id: base.id,
        owner_id: user.id,
        code: composition.code,
        name: composition.name,
        unit: composition.unit,
        unit_price: composition.unit_price,
        source_sheet: composition.source_sheet,
        metadata: composition.metadata,
      })),
    );

    if (insertError) {
      redirect(withQuery("/references", "error", getDatabaseErrorMessage(insertError.message)));
    }

    importedCount = parsedCompositions.length;
  }

  revalidatePath("/references");
  redirect(
    withQuery(
      "/references",
      "success",
      importedCount > 0
        ? packageImport
          ? `Base oficial criada com ${importedCount} composicao(oes) importada(s) do pacote ${packageImport.packageFileName}.`
          : `Base oficial criada com ${importedCount} composicao(oes) importada(s).`
        : "Base oficial criada.",
    ),
  );
}

export async function importOfficialReferenceCompositionToWorkAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = importOfficialCompositionSchema.safeParse({
    work_id: formData.get("work_id"),
    official_reference_composition_id: formData.get("official_reference_composition_id"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}/budget-items`,
        "error",
        parsed.error.issues[0]?.message ?? "Referencia oficial invalida.",
      ),
    );
  }

  const { data: officialComposition, error: officialCompositionError } = await supabase
    .from("official_reference_compositions")
    .select("*, official_reference_bases(*)")
    .eq("id", parsed.data.official_reference_composition_id)
    .single();

  if (officialCompositionError || !officialComposition) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}/budget-items`,
        "error",
        getDatabaseErrorMessage(officialCompositionError?.message ?? "Referencia oficial nao encontrada."),
      ),
    );
  }

  const { data: existingComposition } = await supabase
    .from("cost_compositions")
    .select("id")
    .eq("work_id", parsed.data.work_id)
    .eq("official_reference_composition_id", parsed.data.official_reference_composition_id)
    .maybeSingle();

  if (existingComposition) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}/budget-items`,
        "success",
        "Essa composicao oficial ja foi importada para a obra.",
      ),
    );
  }

  const baseLabel =
    (officialComposition as { official_reference_bases?: { source_system?: string; version_label?: string | null } | null })
      .official_reference_bases?.source_system ?? "Base oficial";

  const { data: insertedComposition, error: insertCompositionError } = await supabase
    .from("cost_compositions")
    .insert({
      work_id: parsed.data.work_id,
      owner_id: user.id,
      code: officialComposition.code,
      name: officialComposition.name,
      unit: officialComposition.unit,
      notes: `Importada de ${baseLabel}${officialComposition.official_reference_bases?.version_label ? ` ${officialComposition.official_reference_bases.version_label}` : ""}.`,
      official_reference_composition_id: parsed.data.official_reference_composition_id,
    })
    .select("id")
    .single();

  if (insertCompositionError || !insertedComposition) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}/budget-items`,
        "error",
        getDatabaseErrorMessage(insertCompositionError?.message ?? "Nao foi possivel importar a composicao oficial."),
      ),
    );
  }

  const { error: inputError } = await supabase.from("composition_inputs").insert({
    composition_id: insertedComposition.id,
    owner_id: user.id,
    description: `${baseLabel} ${officialComposition.code}`,
    unit: officialComposition.unit,
    quantity: 1,
    unit_cost: officialComposition.unit_price,
  });

  if (inputError) {
    redirect(withQuery(`/works/${parsed.data.work_id}/budget-items`, "error", getDatabaseErrorMessage(inputError.message)));
  }

  revalidatePath("/references");
  revalidatePath(`/works/${parsed.data.work_id}/budget-items`);
  redirect(withQuery(`/works/${parsed.data.work_id}/budget-items`, "success", "Composicao oficial importada para a obra."));
}

export async function updateOfficialReferenceBaseStatusAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = officialReferenceBaseStatusSchema.safeParse({
    base_id: formData.get("base_id"),
    is_published: formData.get("is_published"),
    is_active: formData.get("is_active"),
  });

  if (!parsed.success) {
    redirect(withQuery("/references", "error", "Status da base oficial invalido."));
  }

  const { data: base, error: baseError } = await supabase
    .from("official_reference_bases")
    .select("id, owner_id, family_key, scope")
    .eq("id", parsed.data.base_id)
    .single();

  if (baseError || !base) {
    redirect(withQuery("/references", "error", getDatabaseErrorMessage(baseError?.message ?? "Base nao encontrada.")));
  }

  if (base.scope !== "custom" || base.owner_id !== user.id) {
    redirect(withQuery("/references", "error", "Apenas bases personalizadas da sua conta podem ser alteradas aqui."));
  }

  const isPublished = parsed.data.is_published === "true";
  const isActive = parsed.data.is_active === "true";

  if (isActive) {
    await supabase
      .from("official_reference_bases")
      .update({ is_active: false })
      .eq("scope", "custom")
      .eq("family_key", base.family_key)
      .eq("owner_id", user.id);
  }

  const { error } = await supabase
    .from("official_reference_bases")
    .update({
      is_published: isPublished,
      is_active: isActive,
      published_at: isPublished ? new Date().toISOString() : null,
    })
    .eq("id", parsed.data.base_id);

  if (error) {
    redirect(withQuery("/references", "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/references");
  redirect(withQuery("/references", "success", "Status da base atualizado."));
}

export async function deleteOfficialReferenceBaseAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = deleteOfficialReferenceBaseSchema.safeParse({
    base_id: formData.get("base_id"),
  });

  if (!parsed.success) {
    redirect(withQuery("/references", "error", "Base oficial invalida para exclusao."));
  }

  const { data: base, error: baseError } = await supabase
    .from("official_reference_bases")
    .select("id, owner_id, scope")
    .eq("id", parsed.data.base_id)
    .single();

  if (baseError || !base) {
    redirect(withQuery("/references", "error", getDatabaseErrorMessage(baseError?.message ?? "Base nao encontrada.")));
  }

  if (base.scope !== "custom" || base.owner_id !== user.id) {
    redirect(withQuery("/references", "error", "Apenas bases personalizadas da sua conta podem ser excluidas aqui."));
  }

  const { error } = await supabase
    .from("official_reference_bases")
    .delete()
    .eq("id", parsed.data.base_id);

  if (error) {
    redirect(withQuery("/references", "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/references");
  redirect(withQuery("/references", "success", "Base oficial removida."));
}

async function saveWorkReferenceProfiles(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  workId: string;
  primaryFamilyKey: string;
  primaryBaseDate?: string;
  primaryStateCode?: string;
  primaryIsDesonerated: boolean;
  auxiliaryBaseIds: string[];
}) {
  const { supabase, userId, workId, primaryFamilyKey, primaryBaseDate, primaryStateCode, primaryIsDesonerated, auxiliaryBaseIds } = params;

  const { data: visibleBases, error: visibleBasesError } = await supabase
    .from("official_reference_bases")
    .select("*")
    .or(`scope.eq.system,owner_id.eq.${userId}`);

  if (visibleBasesError) {
    return getDatabaseErrorMessage(visibleBasesError.message);
  }

  const eligibleBases = (visibleBases ?? []).filter(
    (base) => base.family_key === primaryFamilyKey && (base.scope === "custom" || base.is_published || base.is_active),
  );

  const exactMatches = eligibleBases.filter(
    (base) =>
      (primaryBaseDate ? base.base_date === primaryBaseDate : true) &&
      (primaryStateCode ? base.state_code === primaryStateCode : true) &&
      base.is_desonerated === primaryIsDesonerated,
  );

  const packageLevelMatches = eligibleBases.filter(
    (base) =>
      (primaryBaseDate ? base.base_date === primaryBaseDate : true) &&
      (!base.state_code || !primaryStateCode || base.state_code === primaryStateCode),
  );

  const selectedPrimaryBase =
    exactMatches.find((base) => base.is_active) ??
    exactMatches.find((base) => base.is_published) ??
    exactMatches[0] ??
    packageLevelMatches.find((base) => base.is_active) ??
    packageLevelMatches.find((base) => base.is_published) ??
    packageLevelMatches[0];

  if (!selectedPrimaryBase) {
    return "Nao encontramos uma base publicada/ativa com a combinacao de sistema, data-base, UF e desoneracao escolhida.";
  }

  const auxiliaryBases = (visibleBases ?? []).filter((base) => auxiliaryBaseIds.includes(base.id));
  const invalidAuxiliary = auxiliaryBases.find((base) => !(base.scope === "custom" || base.is_published || base.is_active));

  if (invalidAuxiliary) {
    return "Uma das bases auxiliares selecionadas nao esta disponivel para uso.";
  }

  const { error: deleteProfilesError } = await supabase.from("work_reference_profiles").delete().eq("work_id", workId);

  if (deleteProfilesError && !deleteProfilesError.message.includes("work_reference_profiles")) {
    return getDatabaseErrorMessage(deleteProfilesError.message);
  }

  const profilePayload = [
    {
      work_id: workId,
      owner_id: userId,
      role: "primary",
      base_id: selectedPrimaryBase.id,
      family_key: selectedPrimaryBase.family_key,
      source_system: selectedPrimaryBase.source_system,
      state_code: primaryStateCode || null,
      is_desonerated: primaryIsDesonerated,
      base_date: primaryBaseDate || selectedPrimaryBase.base_date || null,
    },
    ...auxiliaryBases
      .filter((base) => base.id !== selectedPrimaryBase.id)
      .map((base) => ({
        work_id: workId,
        owner_id: userId,
        role: "auxiliary" as const,
        base_id: base.id,
        family_key: base.family_key,
        source_system: base.source_system,
        state_code: base.state_code,
        is_desonerated: base.is_desonerated,
        base_date: base.base_date,
      })),
  ];

  const { error: insertProfilesError } = await supabase.from("work_reference_profiles").insert(profilePayload);

  if (insertProfilesError && !insertProfilesError.message.includes("work_reference_profiles")) {
    return getDatabaseErrorMessage(insertProfilesError.message);
  }

  const { error: updateWorkError } = await supabase
    .from("works")
    .update({ primary_reference_base_id: selectedPrimaryBase.id })
    .eq("id", workId);

  if (updateWorkError) {
    return getDatabaseErrorMessage(updateWorkError.message);
  }

  return null;
}

export async function updateWorkPrimaryReferenceAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = workReferenceSetupSchema.safeParse({
    work_id: formData.get("work_id"),
    primary_family_key: formData.get("primary_family_key"),
    primary_base_date: formData.get("primary_base_date") || "",
    primary_state_code: formData.get("primary_state_code") || "",
    primary_is_desonerated: formData.get("primary_is_desonerated") === "on",
    auxiliary_base_ids: formData.getAll("auxiliary_base_ids"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}/summary`,
        "error",
        parsed.error.issues[0]?.message ?? "Configuracao de base invalida.",
      ),
    );
  }

  const referenceError = await saveWorkReferenceProfiles({
    supabase,
    userId: user.id,
    workId: parsed.data.work_id,
    primaryFamilyKey: parsed.data.primary_family_key,
    primaryBaseDate: parsed.data.primary_base_date,
    primaryStateCode: parsed.data.primary_state_code,
    primaryIsDesonerated: parsed.data.primary_is_desonerated,
    auxiliaryBaseIds: parsed.data.auxiliary_base_ids,
  });

  if (referenceError) {
    redirect(withQuery(`/works/${parsed.data.work_id}/summary`, "error", referenceError));
  }

  revalidatePath(`/works/${parsed.data.work_id}/summary`);
  revalidatePath(`/works/${parsed.data.work_id}/budget-items`);
  redirect(withQuery(`/works/${parsed.data.work_id}/summary`, "success", "Referencias oficiais da obra atualizadas."));
}

export async function deleteWorkAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const { error } = await supabase.from("works").delete().eq("id", workId);

  if (error) {
    redirect(withQuery("/works", "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath("/dashboard");
  revalidatePath("/works");
  redirect(withQuery("/works", "success", "Obra removida."));
}

export async function saveBudgetItemAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const returnPath = `/works/${formData.get("work_id")}/budget-items`;
  console.log("[saveBudgetItemAction] start", {
    workId: formData.get("work_id"),
    itemId: formData.get("item_id"),
  });

  const parsed = budgetItemSchema.safeParse({
    work_id: formData.get("work_id"),
    item_id: formData.get("item_id") || undefined,
    parent_id: formData.get("parent_id") || "",
    code: formData.get("code"),
    reference_code: formData.get("reference_code"),
    description: formData.get("description"),
    unit: formData.get("unit"),
    quantity: formData.get("quantity") ?? 0,
    unit_price: formData.get("unit_price") ?? 0,
    reference_source: formData.get("reference_source"),
    reference_unit_price: formData.get("reference_unit_price") ?? 0,
    real_unit_price: formData.get("real_unit_price") ?? formData.get("unit_price") ?? 0,
    item_bdi_pct: formData.get("item_bdi_pct") ?? 0,
    composition_id: formData.get("composition_id") || "",
    official_reference_composition_id: formData.get("official_reference_composition_id") || "",
  });

  if (!parsed.success) {
    console.log("[saveBudgetItemAction] schema_error", parsed.error.issues[0]?.message);
    redirect(withQuery(returnPath, "error", parsed.error.issues[0]?.message ?? "Item invalido."));
  }

  console.log("[saveBudgetItemAction] parsed", {
    workId: parsed.data.work_id,
    itemId: parsed.data.item_id ?? null,
    code: parsed.data.code ?? null,
    parentId: parsed.data.parent_id ?? null,
    compositionId: parsed.data.composition_id ?? null,
  });

  const parentId = parsed.data.parent_id || null;
  const compositionId = parsed.data.composition_id || null;
  const officialReferenceCompositionId = parsed.data.official_reference_composition_id || null;
  const manualRealUnitPrice = parsed.data.real_unit_price ?? parsed.data.unit_price;
  const usesManualPrice = itemUsesManualPrice({
    composition_id: compositionId,
    unit_price: manualRealUnitPrice,
  });

  if (!compositionId && !usesManualPrice) {
    redirect(
      withQuery(
        returnPath,
        "error",
        "Informe um valor a realizar maior que zero ou vincule uma composicao ao item.",
      ),
    );
  }

  if (compositionId && Number(manualRealUnitPrice) > 0) {
    redirect(
      withQuery(
        returnPath,
        "error",
        "Use valor a realizar ou composicao. Para item com composicao, deixe o valor a realizar zerado.",
      ),
    );
  }

  console.log("[saveBudgetItemAction] loading_existing_items");
  const { data: existingItems, error: existingItemsError } = await supabase
    .from("budget_items")
    .select("id, parent_id, code")
    .eq("work_id", parsed.data.work_id);
  console.log("[saveBudgetItemAction] loaded_existing_items", {
    count: existingItems?.length ?? 0,
    error: existingItemsError?.message ?? null,
  });

  if (existingItemsError) {
    console.log("[saveBudgetItemAction] existing_items_error", existingItemsError.message);
    redirect(withQuery(returnPath, "error", getDatabaseErrorMessage(existingItemsError.message)));
  }

  const items = (existingItems ?? []) as (BudgetItemHierarchyRecord & { code: string | null })[];

  if (
    parsed.data.code?.trim() &&
    items.some(
      (item) =>
        item.code?.trim().toLowerCase() === parsed.data.code?.trim().toLowerCase() &&
        item.id !== parsed.data.item_id,
    )
  ) {
    redirect(
      withQuery(
        returnPath,
        "error",
        "Ja existe um item com esse codigo nesta obra. Use um codigo unico para facilitar a planilha.",
      ),
    );
  }

  if (parsed.data.item_id && wouldCreateCycle(parsed.data.item_id, parentId, items)) {
    redirect(
      withQuery(
        returnPath,
        "error",
        "A hierarquia informada cria um ciclo. Escolha outro item pai.",
      ),
    );
  }

  if (!parsed.data.item_id && parentId && !items.some((item) => item.id === parentId)) {
    redirect(withQuery(returnPath, "error", "O item pai selecionado nao foi encontrado."));
  }

  const payload = {
    work_id: parsed.data.work_id,
    owner_id: user.id,
    parent_id: parentId,
    code: parsed.data.code?.trim() || null,
    reference_code: parsed.data.reference_code?.trim() || null,
    description: parsed.data.description,
    unit: parsed.data.unit || null,
    quantity: parsed.data.quantity,
    unit_price: manualRealUnitPrice,
    reference_source: parsed.data.reference_source?.trim() || null,
    reference_unit_price: parsed.data.reference_unit_price ?? 0,
    real_unit_price: manualRealUnitPrice,
    item_bdi_pct: parsed.data.item_bdi_pct ?? 0,
    composition_id: compositionId,
    official_reference_composition_id: officialReferenceCompositionId,
  };

  const query = parsed.data.item_id
    ? supabase.from("budget_items").update(payload).eq("id", parsed.data.item_id)
    : supabase.from("budget_items").insert(payload);

  console.log("[saveBudgetItemAction] saving_item", {
    mode: parsed.data.item_id ? "update" : "insert",
    itemId: parsed.data.item_id ?? null,
  });
  const { error } = await query;
  console.log("[saveBudgetItemAction] save_result", {
    error: error?.message ?? null,
  });

  if (error) {
    console.log("[saveBudgetItemAction] save_error", error.message);
    redirect(withQuery(returnPath, "error", getDatabaseErrorMessage(error.message)));
  }

  console.log("[saveBudgetItemAction] saved", {
    workId: parsed.data.work_id,
    itemId: parsed.data.item_id ?? "new",
  });
  revalidatePath(returnPath);
  console.log("[saveBudgetItemAction] redirect", returnPath);
  redirect(withQuery(returnPath, "success", "Item orcamentario salvo."));
}

export async function deleteBudgetItemAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const itemId = z.string().uuid().parse(formData.get("item_id"));
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const { error } = await supabase.from("budget_items").delete().eq("id", itemId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Item removido."));
}

export async function createCompositionAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = compositionSchema.safeParse({
    work_id: formData.get("work_id"),
    code: formData.get("code"),
    name: formData.get("name"),
    unit: formData.get("unit"),
    notes: formData.get("notes"),
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${formData.get("work_id")}`, "error", parsed.error.issues[0]?.message ?? "Composicao invalida."));
  }

  const normalizedCode = parsed.data.code?.trim() || null;

  if (normalizedCode) {
    const { data: existingCompositions, error: existingCompositionsError } = await supabase
      .from("cost_compositions")
      .select("id, code")
      .eq("work_id", parsed.data.work_id);

    if (existingCompositionsError) {
      redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(existingCompositionsError.message)));
    }

    const hasDuplicateCode = (existingCompositions ?? []).some(
      (composition) => composition.code?.trim().toLowerCase() === normalizedCode.toLowerCase(),
    );

    if (hasDuplicateCode) {
      redirect(
        withQuery(
          `/works/${parsed.data.work_id}/documents`,
          "error",
          "Ja existe uma composicao com esse codigo nesta obra. Use um codigo unico.",
        ),
      );
    }
  }

  const { error } = await supabase.from("cost_compositions").insert({
    work_id: parsed.data.work_id,
    owner_id: user.id,
    code: normalizedCode,
    name: parsed.data.name,
    unit: parsed.data.unit || null,
    notes: parsed.data.notes || null,
  });

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", "Composicao criada."));
}

export async function addCompositionInputAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const workId = z.string().uuid().parse(formData.get("work_id"));
  const parsed = compositionInputSchema.safeParse({
    composition_id: formData.get("composition_id"),
    description: formData.get("description"),
    unit: formData.get("unit"),
    quantity: formData.get("quantity") ?? 0,
    unit_cost: formData.get("unit_cost") ?? 0,
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${workId}`, "error", parsed.error.issues[0]?.message ?? "Insumo invalido."));
  }

  if (parsed.data.quantity <= 0 || parsed.data.unit_cost <= 0) {
    redirect(
      withQuery(
        `/works/${workId}`,
        "error",
        "Informe quantidade e custo unitario maiores que zero para o insumo da composicao.",
      ),
    );
  }

  const { error } = await supabase.from("composition_inputs").insert({
    composition_id: parsed.data.composition_id,
    owner_id: user.id,
    description: parsed.data.description,
    unit: parsed.data.unit || null,
    quantity: parsed.data.quantity,
    unit_cost: parsed.data.unit_cost,
  });

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Insumo adicionado."));
}

export async function deleteCompositionAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const compositionId = z.string().uuid().parse(formData.get("composition_id"));
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const { error } = await supabase.from("cost_compositions").delete().eq("id", compositionId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Composicao removida."));
}

export async function deleteCompositionInputAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const inputId = z.string().uuid().parse(formData.get("input_id"));
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const { error } = await supabase.from("composition_inputs").delete().eq("id", inputId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Insumo removido."));
}

export async function saveSupplierAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = supplierSchema.safeParse({
    work_id: formData.get("work_id") || undefined,
    supplier_id: formData.get("supplier_id") || undefined,
    return_path: formData.get("return_path") || undefined,
    name: formData.get("name"),
    contact_name: formData.get("contact_name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    notes: formData.get("notes"),
  });

  if (!parsed.success) {
    const returnPath = String(formData.get("return_path") || "/suppliers");
    redirect(withQuery(returnPath, "error", parsed.error.issues[0]?.message ?? "Fornecedor invalido."));
  }

  const returnPath = parsed.data.return_path || (parsed.data.work_id ? `/works/${parsed.data.work_id}` : "/suppliers");

  const payload = {
    owner_id: user.id,
    work_id: null,
    name: parsed.data.name.trim(),
    contact_name: parsed.data.contact_name?.trim() || null,
    email: parsed.data.email?.trim() || null,
    phone: parsed.data.phone?.trim() || null,
    notes: parsed.data.notes?.trim() || null,
  };

  const query = parsed.data.supplier_id
    ? supabase.from("suppliers").update(payload).eq("id", parsed.data.supplier_id)
    : supabase.from("suppliers").insert(payload);

  const { error } = await query;

  if (error) {
    redirect(withQuery(returnPath, "error", getDatabaseErrorMessage(error.message)));
  }

  if (parsed.data.work_id) {
    revalidatePath(`/works/${parsed.data.work_id}`);
  }
  revalidatePath("/suppliers");
  redirect(withQuery(returnPath, "success", "Fornecedor salvo na base reutilizavel."));
}

export async function deleteSupplierAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const supplierId = z.string().uuid().parse(formData.get("supplier_id"));
  const workId = z.string().uuid().optional().parse(formData.get("work_id") || undefined);
  const returnPath = z.string().min(1).optional().parse(formData.get("return_path") || undefined) || (workId ? `/works/${workId}` : "/suppliers");

  const { error } = await supabase.from("suppliers").delete().eq("id", supplierId);

  if (error) {
    redirect(withQuery(returnPath, "error", getDatabaseErrorMessage(error.message)));
  }

  if (workId) {
    revalidatePath(`/works/${workId}`);
  }
  revalidatePath("/suppliers");
  redirect(withQuery(returnPath, "success", "Fornecedor removido da base."));
}

export async function saveSupplierQuoteAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = supplierQuoteSchema.safeParse({
    work_id: formData.get("work_id"),
    quote_id: formData.get("quote_id") || undefined,
    budget_item_id: formData.get("budget_item_id"),
    supplier_id: formData.get("supplier_id"),
    description: formData.get("description"),
    unit_price: formData.get("unit_price"),
    lead_time_days: formData.get("lead_time_days") === "" ? Number.NaN : formData.get("lead_time_days"),
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${formData.get("work_id")}`, "error", parsed.error.issues[0]?.message ?? "Cotacao invalida."));
  }

  const leadTime =
    typeof parsed.data.lead_time_days === "number" && !Number.isNaN(parsed.data.lead_time_days)
      ? parsed.data.lead_time_days
      : null;

  const payload = {
    owner_id: user.id,
    work_id: parsed.data.work_id,
    budget_item_id: parsed.data.budget_item_id,
    supplier_id: parsed.data.supplier_id,
    description: parsed.data.description.trim(),
    unit_price: parsed.data.unit_price,
    lead_time_days: leadTime,
  };

  const query = parsed.data.quote_id
    ? supabase.from("supplier_quotes").update(payload).eq("id", parsed.data.quote_id)
    : supabase.from("supplier_quotes").insert(payload);

  const { error } = await query;

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", "Cotacao salva."));
}

export async function deleteSupplierQuoteAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const quoteId = z.string().uuid().parse(formData.get("quote_id"));
  const workId = z.string().uuid().parse(formData.get("work_id"));

  const { error } = await supabase.from("supplier_quotes").delete().eq("id", quoteId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Cotacao removida."));
}

export async function extractBudgetItemSuggestionsAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = extractSuggestionsSchema.safeParse({
    work_id: formData.get("work_id"),
    document_ids: formData.getAll("document_ids"),
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${formData.get("work_id")}`, "error", parsed.error.issues[0]?.message ?? "Selecione documentos validos para extrair os quantitativos."));
  }

  const { data: documents, error: documentError } = await supabase
    .from("bid_documents")
    .select("*")
    .eq("work_id", parsed.data.work_id)
    .in("id", parsed.data.document_ids);

  if (documentError || !documents || documents.length === 0) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Documentos do edital nao encontrados para extracao."));
  }

  const suggestionsByDocument = await Promise.all(
    documents.map(async (document) => {
      const { data: file, error: downloadError } = await supabase.storage
        .from("bid-documents")
        .download(document.storage_path);

      if (downloadError || !file) {
        throw new Error("Nao foi possivel baixar um dos PDFs selecionados para extracao.");
      }

      const buffer = await file.arrayBuffer();
      const suggestions = isPdfDocument(document.file_name, document.mime_type)
        ? await extractBudgetItemSuggestionsFromPdf(buffer)
        : isSpreadsheetDocument(document.file_name, document.mime_type)
          ? await extractBudgetItemSuggestionsFromSpreadsheet(buffer)
          : [];

      return suggestions.map((suggestion) => ({
        work_id: parsed.data.work_id,
        owner_id: user.id,
        source_document_id: document.id,
        reference_source: suggestion.referenceSource,
        code: suggestion.code,
        description: suggestion.description,
        unit: suggestion.unit,
        quantity: suggestion.quantity,
        raw_line: suggestion.rawLine,
      }));
    }),
  ).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Nao foi possivel processar os PDFs selecionados.";
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", message));
  });

  await supabase
    .from("budget_item_suggestions")
    .delete()
    .eq("work_id", parsed.data.work_id)
    .in("source_document_id", parsed.data.document_ids)
    .in("status", ["pending_review", "discarded"]);

  const suggestions = suggestionsByDocument.flat();

  if (suggestions.length === 0) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Nenhuma linha de quantitativo foi identificada nos documentos selecionados."));
  }

  const { error } = await supabase.from("budget_item_suggestions").insert(suggestions);

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", `${suggestions.length} sugestao(oes) de quantitativo extraidas de ${documents.length} documento(s).`));
}

export async function importStructuredSpreadsheetAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const rawDocumentId = formData.get("document_id");
  const rawSheetName = formData.get("sheet_name");
  const parsed = spreadsheetImportSchema.safeParse({
    work_id: formData.get("work_id"),
    document_id: typeof rawDocumentId === "string" ? rawDocumentId : undefined,
    sheet_name: typeof rawSheetName === "string" ? rawSheetName : undefined,
    use_ai: checkboxValue(formData, "use_ai") || formData.get("use_ai") === "true",
    header_row_index: formData.get("header_row_index"),
    skip_group_rows: checkboxValue(formData, "skip_group_rows") || formData.get("skip_group_rows") === "true",
    item_code_index: formData.get("item_code_index"),
    reference_code_index: formData.get("reference_code_index"),
    reference_source_index: formData.get("reference_source_index"),
    description_index: formData.get("description_index"),
    unit_index: formData.get("unit_index"),
    quantity_index: formData.get("quantity_index"),
    unit_price_index: formData.get("unit_price_index"),
    ignore_from_index: formData.get("ignore_from_index"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}/documents`,
        "error",
        parsed.error.issues[0]?.message ?? "Selecione uma planilha valida para importacao estruturada.",
      ),
    );
  }

  const normalizedDocumentId = String(parsed.data.document_id ?? "").trim();
  const hasValidDocumentId = z.string().uuid().safeParse(normalizedDocumentId).success;
  const overrideMapping = {
    itemCodeIndex: normalizeOptionalNumber(parsed.data.item_code_index) ?? null,
    referenceCodeIndex: normalizeOptionalNumber(parsed.data.reference_code_index) ?? null,
    referenceSourceIndex: normalizeOptionalNumber(parsed.data.reference_source_index) ?? null,
    descriptionIndex: normalizeOptionalNumber(parsed.data.description_index) ?? null,
    unitIndex: normalizeOptionalNumber(parsed.data.unit_index) ?? null,
    quantityIndex: normalizeOptionalNumber(parsed.data.quantity_index) ?? null,
    unitPriceIndex: normalizeOptionalNumber(parsed.data.unit_price_index) ?? null,
    ignoreFromIndex: normalizeOptionalNumber(parsed.data.ignore_from_index) ?? null,
  };
  const hasManualMapping = Object.values(overrideMapping).some((value) => value !== null);
  const headerRowIndex = normalizeOptionalNumber(parsed.data.header_row_index);

  const documentQuery = supabase
    .from("bid_documents")
    .select("*")
    .eq("work_id", parsed.data.work_id);

  const { data: document, error: documentError } = hasValidDocumentId
    ? await documentQuery.eq("id", normalizedDocumentId).maybeSingle()
    : await documentQuery.order("created_at", { ascending: true }).limit(1).maybeSingle();

  if (documentError || !document) {
    redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", "Documento da obra nao encontrado para a importacao estruturada."));
  }

  if (!isSpreadsheetUploadDocument(document)) {
    const { data: fallbackSpreadsheet } = await supabase
      .from("bid_documents")
      .select("*")
      .eq("work_id", parsed.data.work_id)
      .order("created_at", { ascending: true });

    const firstSpreadsheet = (fallbackSpreadsheet ?? []).find((candidate) => isSpreadsheetUploadDocument(candidate));

    if (!firstSpreadsheet) {
      redirect(
        withQuery(
          `/works/${parsed.data.work_id}`,
          "error",
          "Nao existe nenhuma planilha XLSX, XLS ou CSV anexada nesta obra para a importacao estruturada.",
        ),
      );
    }

    const { data: file, error: downloadError } = await supabase.storage
      .from("bid-documents")
      .download(firstSpreadsheet.storage_path);

    if (downloadError || !file) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", "Nao foi possivel baixar a planilha selecionada."));
    }

    const importResult = await parseStructuredBidSpreadsheet(await file.arrayBuffer(), {
      selectedSheetName: parsed.data.sheet_name?.trim() || undefined,
      useAI: parsed.data.use_ai,
      overrideMapping: hasManualMapping ? overrideMapping : undefined,
      headerRowIndex,
      skipGroupLikeRows: parsed.data.skip_group_rows ?? true,
    });

    if (importResult.budgetItems.length === 0 && importResult.memories.length === 0 && !importResult.bdi) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", "A planilha nao trouxe dados suficientes para importacao estruturada."));
    }

    const sortedItems = sortBudgetItemsForImport(importResult.budgetItems);
    if (sortedItems.length === 0) {
      redirect(
        withQuery(
          `/works/${parsed.data.work_id}/documents`,
          "error",
          buildStructuredImportEmptyMessage(importResult, parsed.data.sheet_name?.trim() || null, overrideMapping),
        ),
      );
    }
    const { data: existingItems, error: existingItemsError } = await supabase
      .from("budget_items")
      .select("id, code, composition_id, official_reference_composition_id, unit_price, real_unit_price, item_bdi_pct")
      .eq("work_id", parsed.data.work_id);

    if (existingItemsError) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(existingItemsError.message)));
    }

    const codeToId = new Map(
      (existingItems ?? [])
        .filter((item) => item.code)
        .map((item) => [String(item.code).trim(), String(item.id)]),
    );

    for (const item of sortedItems) {
      const payload = {
        work_id: parsed.data.work_id,
        owner_id: user.id,
        code: item.code,
        reference_code: item.referenceCode,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
        reference_source: item.referenceSource,
        reference_unit_price: item.unitPrice,
        parent_id: null,
      };

      const existingId = codeToId.get(item.code);
      if (existingId) {
        const existingItem = (existingItems ?? []).find((candidate) => candidate.id === existingId);
        const updatePayload = {
          ...payload,
          unit_price: existingItem?.unit_price ?? item.unitPrice,
          real_unit_price:
            existingItem && Number(existingItem.real_unit_price ?? 0) > 0 ? existingItem.real_unit_price : item.unitPrice,
          item_bdi_pct: existingItem?.item_bdi_pct ?? 0,
          composition_id: existingItem?.composition_id ?? null,
          official_reference_composition_id: existingItem?.official_reference_composition_id ?? null,
        };
        const { error } = await supabase.from("budget_items").update(updatePayload).eq("id", existingId);
        if (error) {
          redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(error.message)));
        }
      } else {
        const { data: insertedItem, error } = await supabase
          .from("budget_items")
          .insert({
            ...payload,
            unit_price: item.unitPrice,
            real_unit_price: item.unitPrice,
            item_bdi_pct: 0,
            composition_id: null,
            official_reference_composition_id: null,
          })
          .select("id")
          .single();

        if (error || !insertedItem) {
          redirect(
            withQuery(
              `/works/${parsed.data.work_id}/documents`,
              "error",
              getDatabaseErrorMessage(error?.message ?? "Nao foi possivel inserir os itens estruturados."),
            ),
          );
        }

        codeToId.set(item.code, insertedItem.id);
      }
    }

    for (const item of sortedItems) {
      const itemId = codeToId.get(item.code);
      if (!itemId) continue;

      const parentCode = getBudgetParentCode(item.code);
      const parentId = parentCode ? codeToId.get(parentCode) ?? null : null;
      const { error } = await supabase.from("budget_items").update({ parent_id: parentId }).eq("id", itemId);

      if (error) {
          redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(error.message)));
      }
    }

    if (importResult.bdi) {
      const { error: workUpdateError } = await supabase
        .from("works")
        .update({
          indirect_cost_pct: importResult.bdi.indirectCostPct,
          risk_pct: importResult.bdi.riskPct,
          taxes_pct: importResult.bdi.taxesPct,
          profit_pct: importResult.bdi.profitPct,
        })
        .eq("id", parsed.data.work_id);

      if (workUpdateError) {
        redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(workUpdateError.message)));
      }
    }

    const { error: deleteMemoriesError } = await supabase
      .from("budget_item_memories")
      .delete()
      .eq("work_id", parsed.data.work_id)
      .eq("source_document_id", firstSpreadsheet.id);

    if (deleteMemoriesError) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(deleteMemoriesError.message)));
    }

    if (importResult.memories.length > 0) {
      const memoryPayload = importResult.memories.map((memory) => ({
        work_id: parsed.data.work_id,
        owner_id: user.id,
        source_document_id: firstSpreadsheet.id,
        source_sheet: memory.sourceSheet,
        item_code: memory.itemCode,
        item_description: memory.itemDescription || null,
        item_unit: memory.itemUnit,
        quantity: memory.quantity,
        calculation_summary: memory.calculationSummary,
        raw_rows: memory.rawRows,
        linked_budget_item_id: codeToId.get(memory.itemCode) ?? null,
      }));

      const { error: memoryInsertError } = await supabase.from("budget_item_memories").insert(memoryPayload);
      if (memoryInsertError) {
        redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(memoryInsertError.message)));
      }
    }

    revalidatePath(`/works/${parsed.data.work_id}`);
    revalidatePath(`/works/${parsed.data.work_id}/documents`);
    revalidatePath(`/works/${parsed.data.work_id}/budget-items`);
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}/budget-items`,
        "success",
        `${sortedItems.length} item(ns), ${importResult.memories.length} memoria(s) e ${importResult.bdi ? "BDI" : "sem BDI"} importados da planilha${importResult.detectedBudgetSheet ? ` (aba ${importResult.detectedBudgetSheet})` : ""}${importResult.aiEnabled && importResult.aiUsage ? ` • IA: ${importResult.aiUsage.totalTokens} tokens` : ""}.`,
      ),
    );
  }

  const { data: file, error: downloadError } = await supabase.storage
    .from("bid-documents")
    .download(document.storage_path);

  if (downloadError || !file) {
    redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", "Nao foi possivel baixar a planilha selecionada."));
  }

  const importResult = await parseStructuredBidSpreadsheet(await file.arrayBuffer(), {
    selectedSheetName: parsed.data.sheet_name?.trim() || undefined,
    useAI: parsed.data.use_ai,
    overrideMapping: hasManualMapping ? overrideMapping : undefined,
    headerRowIndex,
    skipGroupLikeRows: parsed.data.skip_group_rows ?? true,
  });

  if (importResult.budgetItems.length === 0 && importResult.memories.length === 0 && !importResult.bdi) {
    redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", "A planilha nao trouxe dados suficientes para importacao estruturada."));
  }

  const sortedItems = sortBudgetItemsForImport(importResult.budgetItems);
  if (sortedItems.length === 0) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}/documents`,
        "error",
        buildStructuredImportEmptyMessage(importResult, parsed.data.sheet_name?.trim() || null, overrideMapping),
      ),
    );
  }
  const { data: existingItems, error: existingItemsError } = await supabase
    .from("budget_items")
    .select("id, code, composition_id, official_reference_composition_id, unit_price, real_unit_price, item_bdi_pct")
    .eq("work_id", parsed.data.work_id);

  if (existingItemsError) {
    redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(existingItemsError.message)));
  }

  const codeToId = new Map(
    (existingItems ?? [])
      .filter((item) => item.code)
      .map((item) => [String(item.code).trim(), String(item.id)]),
  );

  for (const item of sortedItems) {
    const payload = {
      work_id: parsed.data.work_id,
      owner_id: user.id,
      code: item.code,
      reference_code: item.referenceCode,
      description: item.description,
      unit: item.unit,
      quantity: item.quantity,
      reference_source: item.referenceSource,
      reference_unit_price: item.unitPrice,
      parent_id: null,
    };

    const existingId = codeToId.get(item.code);
    if (existingId) {
      const existingItem = (existingItems ?? []).find((candidate) => candidate.id === existingId);
      const updatePayload = {
        ...payload,
        unit_price: existingItem?.unit_price ?? item.unitPrice,
        real_unit_price:
          existingItem && Number(existingItem.real_unit_price ?? 0) > 0 ? existingItem.real_unit_price : item.unitPrice,
        item_bdi_pct: existingItem?.item_bdi_pct ?? 0,
        composition_id: existingItem?.composition_id ?? null,
        official_reference_composition_id: existingItem?.official_reference_composition_id ?? null,
      };
      const { error } = await supabase.from("budget_items").update(updatePayload).eq("id", existingId);
      if (error) {
        redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(error.message)));
      }
    } else {
      const { data: insertedItem, error } = await supabase
        .from("budget_items")
        .insert({
          ...payload,
          unit_price: item.unitPrice,
          real_unit_price: item.unitPrice,
          item_bdi_pct: 0,
          composition_id: null,
          official_reference_composition_id: null,
        })
        .select("id")
        .single();

      if (error || !insertedItem) {
        redirect(
          withQuery(
            `/works/${parsed.data.work_id}/documents`,
            "error",
            getDatabaseErrorMessage(error?.message ?? "Nao foi possivel inserir os itens estruturados."),
          ),
        );
      }

      codeToId.set(item.code, insertedItem.id);
    }
  }

  for (const item of sortedItems) {
    const itemId = codeToId.get(item.code);
    if (!itemId) continue;

    const parentCode = getBudgetParentCode(item.code);
    const parentId = parentCode ? codeToId.get(parentCode) ?? null : null;
    const { error } = await supabase.from("budget_items").update({ parent_id: parentId }).eq("id", itemId);

    if (error) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(error.message)));
    }
  }

  if (importResult.bdi) {
    const { error: workUpdateError } = await supabase
      .from("works")
      .update({
        indirect_cost_pct: importResult.bdi.indirectCostPct,
        risk_pct: importResult.bdi.riskPct,
        taxes_pct: importResult.bdi.taxesPct,
        profit_pct: importResult.bdi.profitPct,
      })
      .eq("id", parsed.data.work_id);

    if (workUpdateError) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(workUpdateError.message)));
    }
  }

  const { error: deleteMemoriesError } = await supabase
    .from("budget_item_memories")
    .delete()
    .eq("work_id", parsed.data.work_id)
    .eq("source_document_id", parsed.data.document_id);

  if (deleteMemoriesError) {
    redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(deleteMemoriesError.message)));
  }

  if (importResult.memories.length > 0) {
    const memoryPayload = importResult.memories.map((memory) => ({
      work_id: parsed.data.work_id,
      owner_id: user.id,
      source_document_id: parsed.data.document_id,
      source_sheet: memory.sourceSheet,
      item_code: memory.itemCode,
      item_description: memory.itemDescription || null,
      item_unit: memory.itemUnit,
      quantity: memory.quantity,
      calculation_summary: memory.calculationSummary,
      raw_rows: memory.rawRows,
      linked_budget_item_id: codeToId.get(memory.itemCode) ?? null,
    }));

    const { error: memoryInsertError } = await supabase.from("budget_item_memories").insert(memoryPayload);
    if (memoryInsertError) {
      redirect(withQuery(`/works/${parsed.data.work_id}/documents`, "error", getDatabaseErrorMessage(memoryInsertError.message)));
    }
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  revalidatePath(`/works/${parsed.data.work_id}/documents`);
  revalidatePath(`/works/${parsed.data.work_id}/budget-items`);
  redirect(
    withQuery(
      `/works/${parsed.data.work_id}/budget-items`,
      "success",
      `${sortedItems.length} item(ns), ${importResult.memories.length} memoria(s) e ${importResult.bdi ? "BDI" : "sem BDI"} importados da planilha${importResult.detectedBudgetSheet ? ` (aba ${importResult.detectedBudgetSheet})` : ""}${importResult.aiEnabled && importResult.aiUsage ? ` • IA: ${importResult.aiUsage.totalTokens} tokens` : ""}.`,
    ),
  );
}

export async function importBudgetItemSuggestionAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = suggestionActionSchema.safeParse({
    work_id: formData.get("work_id"),
    suggestion_id: formData.get("suggestion_id"),
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${formData.get("work_id")}`, "error", "Sugestao invalida para importacao."));
  }

  const { data: suggestion, error: suggestionError } = await supabase
    .from("budget_item_suggestions")
    .select("*")
    .eq("id", parsed.data.suggestion_id)
    .eq("work_id", parsed.data.work_id)
    .maybeSingle();

  if (suggestionError || !suggestion) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Sugestao de quantitativo nao encontrada."));
  }

  if (suggestion.status === "imported") {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Essa sugestao ja foi importada anteriormente."));
  }

  if (suggestion.code) {
    const { data: existingItem } = await supabase
      .from("budget_items")
      .select("id")
      .eq("work_id", parsed.data.work_id)
      .eq("code", suggestion.code)
      .maybeSingle();

    if (existingItem) {
      redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Ja existe um item com o mesmo codigo na planilha. Revise antes de importar."));
    }
  }

  const { data: insertedItem, error: insertError } = await supabase
    .from("budget_items")
    .insert({
    work_id: parsed.data.work_id,
    owner_id: user.id,
    code: suggestion.code,
    description: suggestion.description,
    unit: suggestion.unit,
    quantity: suggestion.quantity,
    unit_price: 0,
    reference_source: suggestion.reference_source,
    reference_unit_price: 0,
    real_unit_price: 0,
    item_bdi_pct: 0,
    composition_id: null,
    parent_id: null,
  })
    .select("id")
    .single();

  if (insertError) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(insertError.message)));
  }

  const { error: updateError } = await supabase
    .from("budget_item_suggestions")
    .update({
      status: "imported",
      imported_budget_item_id: insertedItem.id,
    })
    .eq("id", parsed.data.suggestion_id);

  if (updateError) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(updateError.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", "Sugestao importada para a planilha orcamentaria."));
}

export async function saveBudgetItemSuggestionAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const parsed = suggestionReviewSchema.safeParse({
    work_id: formData.get("work_id"),
    suggestion_id: formData.get("suggestion_id"),
    code: formData.get("code"),
    description: formData.get("description"),
    unit: formData.get("unit"),
    quantity: formData.get("quantity"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}`,
        "error",
        parsed.error.issues[0]?.message ?? "Nao foi possivel atualizar a sugestao.",
      ),
    );
  }

  const { data: suggestion, error: suggestionError } = await supabase
    .from("budget_item_suggestions")
    .select("id, status")
    .eq("id", parsed.data.suggestion_id)
    .eq("work_id", parsed.data.work_id)
    .maybeSingle();

  if (suggestionError || !suggestion) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Sugestao nao encontrada para edicao."));
  }

  if (suggestion.status !== "pending_review") {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Apenas sugestoes pendentes podem ser ajustadas."));
  }

  const { error } = await supabase
    .from("budget_item_suggestions")
    .update({
      code: parsed.data.code?.trim() || null,
      description: parsed.data.description.trim(),
      unit: parsed.data.unit?.trim() || null,
      quantity: parsed.data.quantity,
    })
    .eq("id", parsed.data.suggestion_id);

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", "Sugestao atualizada para revisao."));
}

export async function importBudgetItemSuggestionsBulkAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const parsed = bulkSuggestionActionSchema.safeParse({
    work_id: formData.get("work_id"),
    suggestion_ids: formData.getAll("suggestion_ids"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}`,
        "error",
        parsed.error.issues[0]?.message ?? "Selecione ao menos uma sugestao para importar.",
      ),
    );
  }

  const { data: suggestions, error: suggestionError } = await supabase
    .from("budget_item_suggestions")
    .select("*")
    .eq("work_id", parsed.data.work_id)
    .in("id", parsed.data.suggestion_ids);

  if (suggestionError || !suggestions || suggestions.length === 0) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "Nenhuma sugestao valida foi encontrada para importacao em lote."));
  }

  const pendingSuggestions = suggestions.filter((suggestion) => suggestion.status === "pending_review");

  if (pendingSuggestions.length === 0) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", "As sugestoes selecionadas ja foram tratadas anteriormente."));
  }

  const selectedCodes = pendingSuggestions
    .map((suggestion) => suggestion.code?.trim().toLowerCase())
    .filter((code): code is string => Boolean(code));
  const duplicatedSelectedCode = selectedCodes.find((code, index) => selectedCodes.indexOf(code) !== index);

  if (duplicatedSelectedCode) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}`,
        "error",
        `Ha mais de uma sugestao selecionada com o codigo ${duplicatedSelectedCode}. Revise antes de importar em lote.`,
      ),
    );
  }

  if (selectedCodes.length > 0) {
    const { data: existingItems, error: existingItemsError } = await supabase
      .from("budget_items")
      .select("code")
      .eq("work_id", parsed.data.work_id)
      .in("code", pendingSuggestions.map((suggestion) => suggestion.code).filter(Boolean));

    if (existingItemsError) {
      redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(existingItemsError.message)));
    }

    const conflictingCode = existingItems
      ?.map((item) => item.code?.trim().toLowerCase())
      .find((code): code is string => Boolean(code));

    if (conflictingCode) {
      redirect(
        withQuery(
          `/works/${parsed.data.work_id}`,
          "error",
          `Ja existe um item com o codigo ${conflictingCode} na planilha. Revise as sugestoes antes da importacao em lote.`,
        ),
      );
    }
  }

  const payload = pendingSuggestions.map((suggestion) => ({
    work_id: parsed.data.work_id,
    owner_id: user.id,
    code: suggestion.code,
    description: suggestion.description,
    unit: suggestion.unit,
      quantity: suggestion.quantity,
      unit_price: 0,
      reference_source: suggestion.reference_source,
      reference_unit_price: 0,
      real_unit_price: 0,
    item_bdi_pct: 0,
    composition_id: null,
    parent_id: null,
  }));

  const { data: insertedItems, error: insertError } = await supabase
    .from("budget_items")
    .insert(payload)
    .select("id");

  if (insertError || !insertedItems || insertedItems.length !== pendingSuggestions.length) {
    redirect(
      withQuery(
        `/works/${parsed.data.work_id}`,
        "error",
        getDatabaseErrorMessage(insertError?.message ?? "Nao foi possivel concluir a importacao em lote."),
      ),
    );
  }

  const updateResults = await Promise.all(
    pendingSuggestions.map((suggestion, index) =>
      supabase
        .from("budget_item_suggestions")
        .update({
          status: "imported",
          imported_budget_item_id: insertedItems[index]?.id ?? null,
        })
        .eq("id", suggestion.id),
    ),
  );

  const failedUpdate = updateResults.find((result) => result.error);

  if (failedUpdate?.error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(failedUpdate.error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(
    withQuery(
      `/works/${parsed.data.work_id}`,
      "success",
      `${pendingSuggestions.length} sugestao(oes) importada(s) para a planilha orcamentaria.`,
    ),
  );
}

export async function discardBudgetItemSuggestionAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const parsed = suggestionActionSchema.safeParse({
    work_id: formData.get("work_id"),
    suggestion_id: formData.get("suggestion_id"),
  });

  if (!parsed.success) {
    redirect(withQuery(`/works/${formData.get("work_id")}`, "error", "Sugestao invalida para descarte."));
  }

  const { error } = await supabase
    .from("budget_item_suggestions")
    .update({ status: "discarded" })
    .eq("id", parsed.data.suggestion_id);

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(withQuery(`/works/${parsed.data.work_id}`, "success", "Sugestao descartada."));
}

export async function discardBudgetItemSuggestionsBulkAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const parsed = bulkSuggestionActionSchema.safeParse({
    work_id: formData.get("work_id"),
    suggestion_ids: formData.getAll("suggestion_ids"),
  });

  if (!parsed.success) {
    redirect(
      withQuery(
        `/works/${formData.get("work_id")}`,
        "error",
        parsed.error.issues[0]?.message ?? "Selecione ao menos uma sugestao para descartar.",
      ),
    );
  }

  const { error } = await supabase
    .from("budget_item_suggestions")
    .update({ status: "discarded" })
    .eq("work_id", parsed.data.work_id)
    .in("id", parsed.data.suggestion_ids);

  if (error) {
    redirect(withQuery(`/works/${parsed.data.work_id}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${parsed.data.work_id}`);
  redirect(
    withQuery(
      `/works/${parsed.data.work_id}`,
      "success",
      `${parsed.data.suggestion_ids.length} sugestao(oes) descartada(s).`,
    ),
  );
}

export async function uploadBidDocumentAction(formData: FormData) {
  const { supabase, user } = await getRequiredUser();
  const workId = z.string().uuid().parse(formData.get("work_id"));
  const file = formData.get("file");

  if (!(file instanceof File) || file.size === 0) {
    redirect(withQuery(`/works/${workId}`, "error", "Selecione um arquivo do edital para enviar."));
  }

  if (!isSupportedBidDocument(file)) {
    redirect(
      withQuery(
        `/works/${workId}`,
        "error",
        "Formato nao suportado. Envie PDF, XLSX, XLS ou CSV.",
      ),
    );
  }

  const safeFileName = sanitizeStorageFileName(file.name);
  const filePath = `${user.id}/${workId}/${Date.now()}-${safeFileName}`;
  const { error: uploadError } = await supabase.storage.from("bid-documents").upload(filePath, file, {
    contentType: file.type,
    upsert: false,
  });

  if (uploadError) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(uploadError.message)));
  }

  const { error } = await supabase.from("bid_documents").insert({
    work_id: workId,
    owner_id: user.id,
    file_name: file.name,
    storage_path: filePath,
    file_size: file.size,
    mime_type: file.type,
    extracted_summary:
      file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf"
        ? "Upload realizado. Documento pronto para leitura assistida."
        : "Upload realizado. Planilha anexada para uso na obra; leitura automatica de planilhas vira em etapa posterior.",
  });

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Edital enviado com sucesso."));
}

export async function deleteBidDocumentAction(formData: FormData) {
  const { supabase } = await getRequiredUser();
  const documentId = z.string().uuid().parse(formData.get("document_id"));
  const workId = z.string().uuid().parse(formData.get("work_id"));
  const storagePath = z.string().min(1).parse(formData.get("storage_path"));

  const { error: storageError } = await supabase.storage.from("bid-documents").remove([storagePath]);

  if (storageError) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(storageError.message)));
  }

  const { error } = await supabase.from("bid_documents").delete().eq("id", documentId);

  if (error) {
    redirect(withQuery(`/works/${workId}`, "error", getDatabaseErrorMessage(error.message)));
  }

  revalidatePath(`/works/${workId}`);
  redirect(withQuery(`/works/${workId}`, "success", "Edital removido."));
}
