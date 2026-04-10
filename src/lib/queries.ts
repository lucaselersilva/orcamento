import { createClient } from "@/lib/supabase/server";
import type {
  BidDocument,
  BudgetItemMemory,
  BudgetItemSuggestion,
  BudgetItem,
  CompositionInput,
  CostComposition,
  OfficialReferenceBase,
  OfficialReferenceComposition,
  OfficialReferenceSyncRun,
  Profile,
  Supplier,
  SupplierQuote,
  Work,
  WorkImport,
  WorkReferenceProfile,
  WorkWithRelations,
} from "@/types/domain";

export async function getCurrentProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();

  return {
    user,
    profile: (profile as Profile | null) ?? null,
  };
}

export async function getDashboardData() {
  const supabase = await createClient();
  const { data: works } = await supabase.from("works").select("*").order("updated_at", { ascending: false });

  return ((works as Work[] | null) ?? []);
}

export async function getWorkById(workId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const workSelect =
    "*, budget_items(*), cost_compositions(*, composition_inputs(*)), supplier_quotes(*), bid_documents(*), budget_item_suggestions(*), budget_item_memories(*), work_reference_profiles(*)";
  const fallbackWorkSelect =
    "*, budget_items(*), cost_compositions(*, composition_inputs(*)), supplier_quotes(*), bid_documents(*)";

  let { data: work, error: workError } = await supabase
    .from("works")
    .select(workSelect)
    .eq("id", workId)
    .maybeSingle();

  if (
    workError?.message.includes("budget_item_suggestions") ||
    workError?.message.includes("budget_item_memories") ||
    workError?.message.includes("work_reference_profiles")
  ) {
    const fallbackResult = await supabase
      .from("works")
      .select(fallbackWorkSelect)
      .eq("id", workId)
      .maybeSingle();

    work = fallbackResult.data
      ? {
          ...fallbackResult.data,
          budget_item_suggestions: [],
          budget_item_memories: [],
          work_reference_profiles: [],
        }
      : null;
    workError = fallbackResult.error;
  }

  if (!work) {
    return null;
  }

  const { data: suppliers } = user
    ? await supabase.from("suppliers").select("*").eq("owner_id", user.id).order("name")
    : { data: [] };

  return {
    ...(work as Omit<WorkWithRelations, "suppliers">),
    suppliers: (suppliers as Supplier[] | null) ?? [],
  } as WorkWithRelations;
}

export async function getWorkOptions() {
  const supabase = await createClient();
  const { data: works } = await supabase
    .from("works")
    .select("id, name, status, updated_at")
    .order("updated_at", { ascending: false });

  return ((works as Pick<Work, "id" | "name" | "status" | "updated_at">[] | null) ?? []);
}

export async function getWorkImports() {
  const supabase = await createClient();
  const { data: imports } = await supabase
    .from("work_imports")
    .select("*")
    .order("created_at", { ascending: false });

  return ((imports as WorkImport[] | null) ?? []);
}

export async function getWorkImportById(importId: string) {
  const supabase = await createClient();
  const { data: workImport } = await supabase.from("work_imports").select("*").eq("id", importId).maybeSingle();
  return (workImport as WorkImport | null) ?? null;
}

export async function getSuppliersPageData() {
  const supabase = await createClient();
  const [{ data: suppliers }, { data: supplierQuotes }, { data: works }] = await Promise.all([
    supabase.from("suppliers").select("*").order("name"),
    supabase.from("supplier_quotes").select("*").order("created_at", { ascending: false }),
    supabase.from("works").select("id, name").order("updated_at", { ascending: false }),
  ]);

  return {
    suppliers: (suppliers as Supplier[] | null) ?? [],
    supplierQuotes: (supplierQuotes as SupplierQuote[] | null) ?? [],
    works: ((works as Pick<Work, "id" | "name">[] | null) ?? []),
  };
}

export async function getOfficialReferencesPageData() {
  const supabase = await createClient();
  const [{ data: bases }, { data: compositions }, { data: syncRuns }] = await Promise.all([
    supabase.from("official_reference_bases").select("*").order("updated_at", { ascending: false }),
    supabase.from("official_reference_compositions").select("*").order("code", { ascending: true }),
    supabase.from("official_reference_sync_runs").select("*").order("created_at", { ascending: false }).limit(20),
  ]);

  const baseMap = new Map(((bases as OfficialReferenceBase[] | null) ?? []).map((base) => [base.id, base]));

  return {
    bases: ((bases as OfficialReferenceBase[] | null) ?? []).map((base) => ({
      ...base,
      compositions: ((compositions as OfficialReferenceComposition[] | null) ?? [])
        .filter((composition) => composition.base_id === base.id)
        .map((composition) => ({ ...composition, base })),
    })),
    compositions: ((compositions as OfficialReferenceComposition[] | null) ?? []).map((composition) => ({
      ...composition,
      base: baseMap.get(composition.base_id),
    })),
    syncRuns: (syncRuns as OfficialReferenceSyncRun[] | null) ?? [],
  };
}

export async function getOfficialReferenceOptions() {
  const supabase = await createClient();
  const [{ data: bases }, { data: compositions }] = await Promise.all([
    supabase.from("official_reference_bases").select("*").order("updated_at", { ascending: false }),
    supabase.from("official_reference_compositions").select("*").order("code", { ascending: true }),
  ]);

  const baseMap = new Map(((bases as OfficialReferenceBase[] | null) ?? []).map((base) => [base.id, base]));

  return {
    bases: (bases as OfficialReferenceBase[] | null) ?? [],
    compositions: ((compositions as OfficialReferenceComposition[] | null) ?? []).map((composition) => ({
      ...composition,
      base: baseMap.get(composition.base_id),
    })),
  };
}

export type WorkRecord = Work;
export type BudgetItemRecord = BudgetItem;
export type CompositionRecord = CostComposition & { composition_inputs: CompositionInput[] };
export type SupplierRecord = Supplier;
export type SupplierQuoteRecord = SupplierQuote;
export type BidDocumentRecord = BidDocument;
export type BudgetItemSuggestionRecord = BudgetItemSuggestion;
export type BudgetItemMemoryRecord = BudgetItemMemory;
export type WorkImportRecord = WorkImport;
export type OfficialReferenceBaseRecord = OfficialReferenceBase;
export type OfficialReferenceCompositionRecord = OfficialReferenceComposition;
export type WorkReferenceProfileRecord = WorkReferenceProfile;
