import * as XLSX from "xlsx";

export interface ParsedOfficialReferenceComposition {
  code: string;
  name: string;
  unit: string | null;
  unit_price: number;
  source_sheet: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

const CODE_HEADERS = ["codigo", "código", "item", "cod", "cod.", "comp", "composicao", "composição"];
const NAME_HEADERS = ["descricao", "descrição", "nome", "servico", "serviço", "titulo", "especificacao", "especificação"];
const UNIT_HEADERS = ["un", "und", "unidade"];
const PRICE_HEADERS = ["preco unitario", "preço unitário", "custo unitario", "custo unitário", "valor unitario", "valor unitário", "preco", "custo"];

function normalizeHeader(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseCurrencyLike(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const normalized = String(value ?? "")
    .replace(/\s+/g, "")
    .replace(/\./g, "")
    .replace(",", ".")
    .replace(/[^0-9.-]/g, "");

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function headerMatches(header: string, candidates: string[]) {
  return candidates.some((candidate) => header.includes(candidate));
}

function detectHeaderRow(rows: unknown[][]) {
  for (let index = 0; index < Math.min(rows.length, 20); index += 1) {
    const row = rows[index] ?? [];
    const headers = row.map(normalizeHeader);

    const codeIndex = headers.findIndex((header) => headerMatches(header, CODE_HEADERS));
    const nameIndex = headers.findIndex((header) => headerMatches(header, NAME_HEADERS));
    const unitIndex = headers.findIndex((header) => headerMatches(header, UNIT_HEADERS));
    const priceIndex = headers.findIndex((header) => headerMatches(header, PRICE_HEADERS));

    if (codeIndex >= 0 && nameIndex >= 0 && (unitIndex >= 0 || priceIndex >= 0)) {
      return { rowIndex: index, codeIndex, nameIndex, unitIndex, priceIndex };
    }
  }

  return null;
}

export function parseOfficialReferenceSpreadsheet(buffer: ArrayBuffer) {
  const workbook = XLSX.read(buffer, { type: "array" });
  const compositions: ParsedOfficialReferenceComposition[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;

    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: false,
    });

    const header = detectHeaderRow(rows);
    if (!header) return;

    for (let index = header.rowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index] ?? [];
      const code = String(row[header.codeIndex] ?? "").trim();
      const name = String(row[header.nameIndex] ?? "").trim();
      const unit = header.unitIndex >= 0 ? String(row[header.unitIndex] ?? "").trim() || null : null;
      const unitPrice = header.priceIndex >= 0 ? parseCurrencyLike(row[header.priceIndex]) : 0;

      if (!code || !name) continue;
      if (name.length < 3) continue;

      compositions.push({
        code,
        name,
        unit,
        unit_price: unitPrice,
        source_sheet: sheetName,
        metadata: {
          imported_from_sheet: sheetName,
          row_number: index + 1,
        },
      });
    }
  });

  const unique = new Map<string, ParsedOfficialReferenceComposition>();

  for (const composition of compositions) {
    const key = `${composition.code}::${composition.name}`;
    if (!unique.has(key)) {
      unique.set(key, composition);
    }
  }

  return Array.from(unique.values());
}
