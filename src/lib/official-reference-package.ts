import JSZip from "jszip";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFParse } from "pdf-parse";
import { parseOfficialReferenceSpreadsheet } from "@/lib/official-reference-import";

export interface OfficialReferencePackageFile {
  path: string;
  size: number;
  type:
    | "composition_analytic"
    | "composition_cost"
    | "input_price"
    | "spreadsheet"
    | "pdf"
    | "other";
  stateCode?: string | null;
  competence?: string | null;
}

export interface ParsedOfficialReferencePackage {
  sourceSystem: string;
  familyKey: string;
  competence: string | null;
  revisionLabel: string | null;
  sourceFormat: string | null;
  versionLabel: string | null;
  packageFileName: string;
  packageMetadata: {
    internal_files: OfficialReferencePackageFile[];
    package_type: "zip";
    detected_spreadsheets: number;
    detected_pdfs: number;
  };
  compositions: ReturnType<typeof parseOfficialReferenceSpreadsheet>;
}

const UNIT_PATTERN =
  /(m2|m3|m²|m³|m|cm|mm|km|un|und|kg|g|t|sc|saco|vb|verba|ls|ls\.|cj|conj|pa|h|dia|dias|mes|mês|gl|l|ha)\b/i;
const PRICE_PATTERN = /\d{1,3}(?:\.\d{3})*,\d{2}$/;
const HEADER_PATTERN =
  /(sinapi|sicro|referencia|referência|relatorio|relatório|desonerad|nao desonerad|não desonerad|pagina|página|codigo\s+descricao|c[oó]digo\s+descri[cç][aã]o|estado|uf|vigencia|vigência)/i;

PDFParse.setWorker(
  pathToFileURL(path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs")).href,
);

function deduplicateCompositions(compositions: ReturnType<typeof parseOfficialReferenceSpreadsheet>) {
  const unique = new Map<string, (typeof compositions)[number]>();

  for (const composition of compositions) {
    const key = `${composition.code}::${composition.name}::${composition.source_sheet ?? ""}`;
    if (!unique.has(key)) {
      unique.set(key, composition);
    }
  }

  return Array.from(unique.values());
}

function normalizeToken(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeText(value: string) {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "")
    .trim();
}

function normalizeUnit(value: string | null) {
  if (!value) return null;

  const normalized = value.toLowerCase();

  if (normalized === "und") return "un";
  if (normalized === "m²") return "m2";
  if (normalized === "m³") return "m3";
  if (normalized === "ls.") return "ls";
  if (normalized === "conj") return "cj";
  if (normalized === "saco") return "sc";
  if (normalized === "verba") return "vb";
  if (normalized === "mês") return "mes";

  return normalized;
}

function parseCurrencyLike(value: string) {
  const normalized = value
    .replace(/\s+/g, "")
    .replace(/\./g, "")
    .replace(",", ".")
    .replace(/[^0-9.-]/g, "");

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function looksLikeCode(token: string) {
  const normalized = token.trim();
  return /^([A-Z]{0,4}[-./]?\d{2,}(?:[-./]\d+)*|\d{3,}(?:\.\d+){0,5}|[A-Z0-9]{4,})$/i.test(normalized);
}

function parseCompositionLine(
  line: string,
  sourcePath: string,
  type: OfficialReferencePackageFile["type"],
  stateCode: string | null,
) {
  const normalizedLine = normalizeText(line);
  if (normalizedLine.length < 20) return null;
  if (HEADER_PATTERN.test(normalizedLine)) return null;

  const tokens = normalizedLine.split(" ").filter(Boolean);
  if (tokens.length < 4) return null;
  if (!looksLikeCode(tokens[0])) return null;

  let priceIndex = -1;
  for (let index = tokens.length - 1; index >= 1; index -= 1) {
    if (PRICE_PATTERN.test(tokens[index])) {
      priceIndex = index;
      break;
    }
  }

  if (priceIndex === -1 && type === "composition_cost") {
    return null;
  }

  let unitIndex = -1;
  const searchLimit = priceIndex >= 0 ? priceIndex : tokens.length;
  for (let index = searchLimit - 1; index >= 1; index -= 1) {
    if (UNIT_PATTERN.test(tokens[index])) {
      unitIndex = index;
      break;
    }
  }

  if (unitIndex === -1) return null;

  const code = tokens[0];
  const description = tokens.slice(1, unitIndex).join(" ").trim();
  if (description.length < 4) return null;
  if (/^\d+$/.test(description)) return null;

  const unit = normalizeUnit(tokens[unitIndex]);
  const unitPrice = priceIndex >= 0 ? parseCurrencyLike(tokens[priceIndex]) : 0;

  return {
    code,
    name: description,
    unit,
    unit_price: unitPrice,
    source_sheet: sourcePath,
    metadata: {
      imported_from_pdf: sourcePath,
      pdf_type: type,
      state_code: stateCode,
      raw_line: normalizedLine,
    },
  };
}

async function parseOfficialReferencePdfCompositions(
  buffer: ArrayBuffer,
  sourcePath: string,
  type: OfficialReferencePackageFile["type"],
  stateCode: string | null,
) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });

  try {
    const result = await parser.getText();
    const lines = result.text
      .split("\n")
      .map(normalizeText)
      .filter(Boolean);

    const compositions = lines
      .map((line) => parseCompositionLine(line, sourcePath, type, stateCode))
      .filter((composition): composition is NonNullable<typeof composition> => Boolean(composition));

    return deduplicateCompositions(compositions);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export function parseOfficialReferencePackageName(fileName: string) {
  const normalized = fileName.replace(/\.zip$/i, "");
  const match = normalized.match(/(SINAPI|SICRO)-(\d{4})-(\d{2})-formato-([a-z0-9]+)(?:_(Retificacao\d+))?/i);

  if (!match) {
    return {
      sourceSystem: "BASE",
      familyKey: "base",
      competence: null,
      revisionLabel: null,
      sourceFormat: null,
      versionLabel: null,
    };
  }

  const [, sourceSystem, year, month, sourceFormat, revisionLabel] = match;
  return {
    sourceSystem: sourceSystem.toUpperCase(),
    familyKey: sourceSystem.toLowerCase(),
    competence: `${year}-${month}`,
    revisionLabel: revisionLabel ?? null,
    sourceFormat: sourceFormat.toLowerCase(),
    versionLabel: `${month}/${year}${revisionLabel ? ` ${revisionLabel}` : ""}`,
  };
}

function classifyInternalFile(path: string): OfficialReferencePackageFile["type"] {
  const normalized = normalizeToken(path);
  if (normalized.endsWith(".xlsx") || normalized.endsWith(".xls") || normalized.endsWith(".csv")) {
    return "spreadsheet";
  }
  if (normalized.includes("analitico") && normalized.includes("compos")) {
    return "composition_analytic";
  }
  if (normalized.includes("custo") && normalized.includes("compos")) {
    return "composition_cost";
  }
  if (normalized.includes("insumos")) {
    return "input_price";
  }
  if (normalized.endsWith(".pdf")) {
    return "pdf";
  }
  return "other";
}

function extractStateCode(path: string) {
  const match = path.match(/_([A-Z]{2})_\d{6}\.pdf$/i);
  return match?.[1]?.toUpperCase() ?? null;
}

function extractCompetence(path: string) {
  const match = path.match(/_(\d{6})/);
  if (!match) return null;
  return `${match[1].slice(0, 4)}-${match[1].slice(4, 6)}`;
}

export async function parseOfficialReferencePackage(buffer: ArrayBuffer, packageFileName: string): Promise<ParsedOfficialReferencePackage> {
  const packageInfo = parseOfficialReferencePackageName(packageFileName);
  const zip = await JSZip.loadAsync(buffer);
  const internalFiles: OfficialReferencePackageFile[] = [];
  const compositions: ReturnType<typeof parseOfficialReferenceSpreadsheet> = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;

    const type = classifyInternalFile(entry.name);
    const size =
      (entry as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ??
      0;

    internalFiles.push({
      path: entry.name,
      size,
      type,
      stateCode: extractStateCode(entry.name),
      competence: extractCompetence(entry.name),
    });

    if (type === "spreadsheet") {
      const entryBuffer = await entry.async("arraybuffer");
      compositions.push(...parseOfficialReferenceSpreadsheet(entryBuffer));
    } else if (type === "composition_cost" || type === "composition_analytic") {
      const entryBuffer = await entry.async("arraybuffer");
      compositions.push(
        ...(await parseOfficialReferencePdfCompositions(entryBuffer, entry.name, type, extractStateCode(entry.name))),
      );
    }
  }

  return {
    ...packageInfo,
    packageFileName,
    packageMetadata: {
      internal_files: internalFiles,
      package_type: "zip",
      detected_spreadsheets: internalFiles.filter((file) => file.type === "spreadsheet").length,
      detected_pdfs: internalFiles.filter((file) => file.type === "pdf" || file.type === "composition_analytic" || file.type === "composition_cost" || file.type === "input_price").length,
    },
    compositions: deduplicateCompositions(compositions),
  };
}
