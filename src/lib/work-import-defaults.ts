import type { Work, WorkImport } from "@/types/domain";

type WorkDraft = Partial<Work> & { work_reference_profiles?: [] };

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function detectNature(text: string) {
  const normalized = normalize(text).toLowerCase();

  if (normalized.includes("rodovia") || normalized.includes("dnit")) return "Rodoviaria";
  if (normalized.includes("paviment") || normalized.includes("recape") || normalized.includes("asfalto")) return "Pavimentacao urbana";
  if (normalized.includes("esgoto") || normalized.includes("drenagem") || normalized.includes("agua")) return "Saneamento";
  if (normalized.includes("escola") || normalized.includes("hospital") || normalized.includes("ubs") || normalized.includes("predio")) return "Edificacao";
  if (normalized.includes("infraestrutura")) return "Infraestrutura";

  return null;
}

function detectStateCode(text: string) {
  const patterns = [/\b([A-Z]{2})\b/, /\/([A-Z]{2})\b/, /\(([A-Z]{2})\)/];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1];
  }

  return null;
}

function detectCity(agency: string | null) {
  if (!agency) return null;

  const normalized = normalize(agency);
  const patterns = [
    /prefeitura municipal de\s+(.+?)(?:\s*\/\s*[A-Z]{2}|\s*-\s*[A-Z]{2}|$)/i,
    /municipio de\s+(.+?)(?:\s*\/\s*[A-Z]{2}|\s*-\s*[A-Z]{2}|$)/i,
    /camara municipal de\s+(.+?)(?:\s*\/\s*[A-Z]{2}|\s*-\s*[A-Z]{2}|$)/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) return match[1].trim();
  }

  return null;
}

function detectHighway(text: string) {
  const match = normalize(text).match(/\b([A-Z]{2,3}-?\d{2,3})\b/i);
  return match?.[1]?.toUpperCase() ?? null;
}

function detectProjectSize(fileCount: number) {
  if (fileCount >= 25) return "grande";
  if (fileCount >= 10) return "medio";
  return "pequeno";
}

export function buildWorkDraftFromImport(workImport: WorkImport): WorkDraft {
  const corpus = [
    workImport.source_file_name,
    workImport.extracted_name,
    workImport.extracted_client_agency,
    workImport.extracted_description,
    workImport.extracted_reference,
    ...workImport.detected_files.map((file) => file.path),
    ...workImport.detected_files.map((file) => file.preview ?? ""),
  ]
    .filter(Boolean)
    .join(" ");

  const agency = workImport.extracted_client_agency ?? null;
  const city = detectCity(agency);
  const stateCode = detectStateCode(corpus) ?? detectStateCode(agency ?? "");

  return {
    name: workImport.extracted_name ?? "",
    client_agency: agency,
    bid_number: workImport.extracted_bid_number ?? workImport.extracted_reference ?? "",
    description: workImport.extracted_description ?? "",
    base_date: workImport.extracted_base_date ?? "",
    status: "em_analise",
    nature: detectNature(corpus),
    state_code: stateCode,
    city,
    unit_name: city ?? "",
    proponent: agency,
    highway: detectHighway(corpus),
    stretch: "",
    substretch: "",
    project_size: detectProjectSize(workImport.detected_files.length),
    extension: null,
    duration_months: null,
    monthly_hours: null,
    auto_generate_variable_installment: false,
    client_name: agency,
    client_document: "",
    client_zipcode: "",
    client_state_code: stateCode,
    client_city: city,
    client_address: "",
    client_neighborhood: "",
    client_number: "",
    client_complement: "",
    client_notes: workImport.extracted_summary ?? "",
    settings: {},
    indirect_cost_pct: 0,
    risk_pct: 0,
    taxes_pct: 0,
    profit_pct: 0,
    work_reference_profiles: [],
  };
}
