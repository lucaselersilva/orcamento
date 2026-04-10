export type WorkStatus = "em_analise" | "em_orcamento" | "proposta_final" | "arquivada";
export type WorkImportStatus = "pending_review" | "approved" | "discarded";
export type BudgetItemSuggestionStatus = "pending_review" | "imported" | "discarded";
export type OfficialReferenceScope = "system" | "custom";
export type OfficialReferenceSyncStatus = "success" | "failed";
export type OfficialReferenceProcessingStatus = "idle" | "queued" | "processing" | "completed" | "failed";
export type WorkReferenceProfileRole = "primary" | "auxiliary";

export interface OfficialReferenceBase {
  id: string;
  owner_id: string | null;
  source_system: string;
  name: string;
  version_label: string | null;
  competence: string | null;
  revision_label: string | null;
  source_format: string | null;
  source_url: string | null;
  package_file_name: string | null;
  package_metadata: Record<string, unknown>;
  base_date: string | null;
  state_code: string | null;
  is_desonerated: boolean;
  notes: string | null;
  scope: OfficialReferenceScope;
  family_key: string;
  is_published: boolean;
  is_active: boolean;
  processing_status: OfficialReferenceProcessingStatus;
  processing_message: string | null;
  processing_started_at: string | null;
  processed_at: string | null;
  published_at: string | null;
  latest_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfficialReferenceComposition {
  id: string;
  base_id: string;
  owner_id: string | null;
  code: string;
  name: string;
  unit: string | null;
  unit_price: number;
  source_sheet: string | null;
  metadata: Record<string, string | number | boolean | null>;
  created_at: string;
  updated_at: string;
  base?: OfficialReferenceBase;
}

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
}

export interface Work {
  id: string;
  owner_id: string;
  name: string;
  client_agency: string | null;
  bid_number: string | null;
  description: string | null;
  status: WorkStatus;
  base_date: string | null;
  primary_reference_base_id: string | null;
  nature: string | null;
  state_code: string | null;
  city: string | null;
  unit_name: string | null;
  proponent: string | null;
  highway: string | null;
  stretch: string | null;
  substretch: string | null;
  project_size: string | null;
  extension: number | null;
  duration_months: number | null;
  monthly_hours: number | null;
  auto_generate_variable_installment: boolean;
  client_name: string | null;
  client_document: string | null;
  client_zipcode: string | null;
  client_state_code: string | null;
  client_city: string | null;
  client_address: string | null;
  client_neighborhood: string | null;
  client_number: string | null;
  client_complement: string | null;
  client_notes: string | null;
  settings: Record<string, unknown>;
  indirect_cost_pct: number;
  risk_pct: number;
  taxes_pct: number;
  profit_pct: number;
  created_at: string;
  updated_at: string;
}

export interface WorkReferenceProfile {
  id: string;
  work_id: string;
  owner_id: string;
  role: WorkReferenceProfileRole;
  base_id: string | null;
  family_key: string;
  source_system: string;
  state_code: string | null;
  is_desonerated: boolean;
  base_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetItem {
  id: string;
  work_id: string;
  owner_id: string;
  parent_id: string | null;
  code: string | null;
  reference_code: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  unit_price: number;
  reference_source: string | null;
  reference_unit_price: number;
  real_unit_price: number;
  item_bdi_pct: number;
  composition_id: string | null;
  official_reference_composition_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CostComposition {
  id: string;
  work_id: string;
  owner_id: string;
  code: string | null;
  name: string;
  unit: string | null;
  notes: string | null;
  official_reference_composition_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompositionInput {
  id: string;
  composition_id: string;
  owner_id: string;
  description: string;
  unit: string | null;
  quantity: number;
  unit_cost: number;
  created_at: string;
}

export interface Supplier {
  id: string;
  owner_id: string;
  work_id: string | null;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
}

export interface SupplierQuote {
  id: string;
  work_id: string;
  owner_id: string;
  budget_item_id: string | null;
  supplier_id: string | null;
  description: string;
  unit_price: number;
  lead_time_days: number | null;
  created_at: string;
}

export interface BidDocument {
  id: string;
  work_id: string;
  owner_id: string;
  file_name: string;
  storage_path: string;
  file_size: number | null;
  mime_type: string | null;
  extracted_summary: string | null;
  created_at: string;
}

export interface OfficialReferenceSyncRun {
  id: string;
  source_system: string;
  family_key: string;
  version_label: string | null;
  base_date: string | null;
  status: OfficialReferenceSyncStatus;
  summary: string | null;
  base_id: string | null;
  created_at: string;
}

export interface BudgetItemSuggestion {
  id: string;
  work_id: string;
  owner_id: string;
  source_document_id: string | null;
  reference_source: string | null;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  status: BudgetItemSuggestionStatus;
  raw_line: string | null;
  imported_budget_item_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetItemMemory {
  id: string;
  work_id: string;
  owner_id: string;
  source_document_id: string | null;
  source_sheet: string;
  item_code: string;
  item_description: string | null;
  item_unit: string | null;
  quantity: number | null;
  calculation_summary: string | null;
  raw_rows: string[][];
  linked_budget_item_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkImportDetectedFile {
  path: string;
  size: number;
  source: "zip_entry" | "nested_zip_entry";
  preview?: string | null;
}

export interface WorkImport {
  id: string;
  owner_id: string;
  source_file_name: string;
  source_file_size: number | null;
  source_storage_path: string | null;
  extracted_name: string | null;
  extracted_client_agency: string | null;
  extracted_bid_number: string | null;
  extracted_description: string | null;
  extracted_base_date: string | null;
  extracted_reference: string | null;
  detected_files: WorkImportDetectedFile[];
  extracted_summary: string | null;
  status: WorkImportStatus;
  created_at: string;
  updated_at: string;
}

export interface WorkWithRelations extends Work {
  budget_items: BudgetItem[];
  cost_compositions: (CostComposition & { composition_inputs: CompositionInput[] })[];
  suppliers: Supplier[];
  supplier_quotes: SupplierQuote[];
  bid_documents: BidDocument[];
  budget_item_suggestions: BudgetItemSuggestion[];
  budget_item_memories: BudgetItemMemory[];
  work_reference_profiles: WorkReferenceProfile[];
}
