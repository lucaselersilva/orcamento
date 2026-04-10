import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFParse } from "pdf-parse";
import { createWorker, PSM } from "tesseract.js";
import * as XLSX from "xlsx";

export interface ExtractedBudgetItemSuggestion {
  code: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  rawLine: string;
  referenceSource: string | null;
}

interface QuantityCandidate {
  quantity: number;
  unit: string | null;
  start: number;
  end: number;
  score: number;
}

interface SpreadsheetColumnMap {
  codeIndex: number | null;
  descriptionIndex: number | null;
  unitIndex: number | null;
  quantityIndex: number | null;
}

const UNIT_REGEX =
  /(m2|m3|m²|m³|m|cm|mm|km|un|und|kg|g|t|sc|saco|vb|verba|ls|ls\.|cj|conj|pa|h|dia|dias|mes|mês|gl|l|ha)\b/gi;
const QUANTITY_UNIT_REGEX =
  /(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:,\d+)?|\d+(?:\.\d+)?)\s*(m2|m3|m²|m³|m|cm|mm|km|un|und|kg|g|t|sc|saco|vb|verba|ls|ls\.|cj|conj|pa|h|dia|dias|mes|mês|gl|l|ha)\b/gi;

const REFERENCE_SOURCE_REGEX = /\b(SINAPI|SICRO|SEINFRA|TCPO|DNIT|DER|SETOP|EMOP|CPOS)\b/i;
const BLOCK_LINE_REGEX =
  /\b(total(?:\s+geral)?|subtotal|resumo|sintetico|sintético|consolidado|etapa|bloco|capitulo|capítulo|grupo|subgrupo)\b/i;
const BLOCK_DESCRIPTION_REGEX =
  /^(servicos preliminares|serviços preliminares|drenagem|terraplenagem|pavimentacao|pavimentação|obras complementares|administracao local|administração local|administracao da obra|administração da obra|sinalizacao horizontal|sinalização horizontal|sinalizacao vertical|sinalização vertical)$/i;

PDFParse.setWorker(
  pathToFileURL(path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs")).href,
);

function normalizeText(text: string) {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "")
    .trim();
}

function normalizeLooseText(text: string) {
  return normalizeText(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeQuantity(value: string) {
  const compact = value.replace(/\s+/g, "");

  if (compact.includes(",") && compact.includes(".")) {
    return Number(compact.replace(/\./g, "").replace(",", "."));
  }

  if (compact.includes(",")) {
    return Number(compact.replace(",", "."));
  }

  return Number(compact);
}

function normalizeUnit(unit: string | null) {
  if (!unit) return null;

  const normalized = unit.toLowerCase();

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

function inferReferenceSource(text: string) {
  const match = normalizeText(text).match(REFERENCE_SOURCE_REGEX);
  return match?.[1]?.toUpperCase() ?? null;
}

function inferUnitFromText(text: string) {
  const normalized = normalizeText(text);
  const directMatch = normalized.match(/\b(m2|m3|m²|m³|un|und|kg|t|vb|verba|ha|cj|conj|sc|saco|h|dia|dias|mes|mês|l)\b/i);

  if (directMatch?.[1]) {
    return normalizeUnit(directMatch[1]);
  }

  return null;
}

function looksLikeBlockLine(description: string, rawLine: string, code: string | null, unit: string | null) {
  const normalizedDescription = normalizeText(description);

  if (code?.endsWith(".0")) return true;
  if (BLOCK_DESCRIPTION_REGEX.test(normalizedDescription)) return true;
  if (BLOCK_LINE_REGEX.test(rawLine) && !unit) return true;
  if (normalizedDescription === normalizedDescription.toUpperCase() && normalizedDescription.length < 50 && !unit) {
    return true;
  }

  return false;
}

function scoreQuantityCandidate(unit: string | null, quantity: number, start: number, lineLength: number) {
  let score = 0;

  if (!unit) return score;

  if (["m2", "m3", "un", "vb", "ha", "cj", "sc", "t", "kg"].includes(unit)) score += 5;
  if (["m", "cm", "mm", "h", "dia", "dias", "mes"].includes(unit)) score += 2;
  if (quantity >= 1000) score += 4;
  else if (quantity >= 100) score += 3;
  else if (quantity >= 10) score += 2;
  else if (quantity >= 1) score += 1;
  if (start < lineLength * 0.75) score += 1;
  if (unit === "cm" || unit === "mm") score -= 1;

  return score;
}

function getQuantityCandidates(line: string) {
  const candidates: QuantityCandidate[] = [];

  for (const match of line.matchAll(QUANTITY_UNIT_REGEX)) {
    const quantity = normalizeQuantity(match[1]);
    const unit = normalizeUnit(match[2]);
    const start = match.index ?? 0;
    const end = start + match[0].length;

    if (!Number.isFinite(quantity) || quantity <= 0) continue;

    candidates.push({
      quantity,
      unit,
      start,
      end,
      score: scoreQuantityCandidate(unit, quantity, start, line.length),
    });
  }

  return candidates.sort((left, right) => right.score - left.score || left.start - right.start);
}

function normalizeDescription(text: string, unit: string | null) {
  let description = text
    .replace(/\b(est[áa]\s+previsto(?:s|as)?|est[áa]\s+prevista(?:s)?|fica\s+previsto(?:s|as)?|ser[áa]\s+executad[oa]s?|dever[áa]\s+ser\s+executad[oa]s?|prev[eê]-?se|o\s+presente\s+item\s+contempla|servi[cç]os?\s+de|execu[cç][aã]o\s+de)\b/gi, "")
    .replace(/\b(em|de)\s+(,|;)/gi, "$2")
    .replace(/^[,;:.\-\s]+/, "")
    .replace(/[,;:.\-\s]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (["m2", "m3", "ha"].includes(unit ?? "")) {
    description = description.replace(/\be\s+\d+(?:[.,]\d+)?\s*(cm|mm|m)\b.*$/i, "").trim();
  }

  description = description.replace(/\b(e|ou|com)\s*$/i, "").trim();

  return description;
}

function buildDescriptionFromCandidate(line: string, candidate: QuantityCandidate) {
  const prefix = normalizeText(line.slice(0, candidate.start));
  const suffix = normalizeText(line.slice(candidate.end)).replace(/^[,;:.\-\s]+/, "");
  const prefixIsNarrative = /(est[áa]\s+previsto|fica\s+previsto|ser[áa]\s+executad[oa]|dever[áa]\s+ser\s+executad[oa]|prev[eê]-?se)/i.test(prefix);

  if (prefixIsNarrative && suffix.length >= 12) {
    return normalizeDescription(suffix, candidate.unit);
  }

  return normalizeDescription(`${prefix} ${suffix}`.trim(), candidate.unit);
}

function parseSuggestionLine(line: string): ExtractedBudgetItemSuggestion | null {
  const normalizedLine = normalizeText(line);

  if (normalizedLine.length < 12) return null;
  if (!/\d/.test(normalizedLine)) return null;
  if (!UNIT_REGEX.test(normalizedLine)) return null;

  const quantityCandidate = getQuantityCandidates(normalizedLine)[0];
  if (!quantityCandidate?.unit) return null;

  const beforeCandidate = normalizedLine.slice(0, quantityCandidate.start).trim();
  const codeMatch = beforeCandidate.match(/^(\d+(?:\.\d+){0,5}|[A-Z]{1,5}[-./]?\d{1,6})\s+/i);
  const code = codeMatch?.[1] ?? null;
  const description = buildDescriptionFromCandidate(normalizedLine, quantityCandidate)
    .replace(/^(\d+(?:\.\d+){0,5}|[A-Z]{1,5}[-./]?\d{1,6})\s+/i, "")
    .trim();

  if (description.length < 4) return null;
  if (looksLikeBlockLine(description, normalizedLine, code, quantityCandidate.unit)) return null;

  return {
    code,
    description,
    unit: quantityCandidate.unit,
    quantity: quantityCandidate.quantity,
    rawLine: normalizedLine,
    referenceSource: inferReferenceSource(normalizedLine),
  };
}

function dedupeSuggestions(suggestions: ExtractedBudgetItemSuggestion[]) {
  const seen = new Set<string>();

  return suggestions.filter((suggestion) => {
    const key = `${suggestion.code ?? ""}|${suggestion.description.toLowerCase()}|${suggestion.unit ?? ""}|${suggestion.quantity}`;

    if (seen.has(key)) return false;

    seen.add(key);
    return true;
  });
}

function scoreHeaderCell(cell: string) {
  const normalized = normalizeLooseText(cell);

  if (/(^| )(codigo|cod\.?|item|insumo)( |$)/.test(normalized)) return "code" as const;
  if (/(^| )(descricao|descrição|descricao do servico|servico|serviço|item\/descricao|especificacao|especificação)( |$)/.test(normalized)) {
    return "description" as const;
  }
  if (/(^| )(unidade|unid\.?|und\.?|um)( |$)/.test(normalized)) return "unit" as const;
  if (/(^| )(quantidade|qtd\.?|qtde\.?|quant)( |$)/.test(normalized)) return "quantity" as const;

  return null;
}

function detectSpreadsheetColumns(rows: string[][]): SpreadsheetColumnMap | null {
  let bestMatch: SpreadsheetColumnMap | null = null;
  let bestScore = 0;

  for (const row of rows.slice(0, 15)) {
    const columnMap: SpreadsheetColumnMap = {
      codeIndex: null,
      descriptionIndex: null,
      unitIndex: null,
      quantityIndex: null,
    };

    row.forEach((cell, index) => {
      const kind = scoreHeaderCell(cell);
      if (!kind) return;

      if (kind === "code" && columnMap.codeIndex === null) columnMap.codeIndex = index;
      if (kind === "description" && columnMap.descriptionIndex === null) columnMap.descriptionIndex = index;
      if (kind === "unit" && columnMap.unitIndex === null) columnMap.unitIndex = index;
      if (kind === "quantity" && columnMap.quantityIndex === null) columnMap.quantityIndex = index;
    });

    const score =
      (columnMap.descriptionIndex !== null ? 3 : 0) +
      (columnMap.quantityIndex !== null ? 3 : 0) +
      (columnMap.unitIndex !== null ? 2 : 0) +
      (columnMap.codeIndex !== null ? 1 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestMatch = columnMap;
    }
  }

  if (!bestMatch || bestMatch.descriptionIndex === null || bestMatch.quantityIndex === null) {
    return null;
  }

  return bestMatch;
}

function parseSpreadsheetSuggestion(
  row: string[],
  columnMap: SpreadsheetColumnMap,
): ExtractedBudgetItemSuggestion | null {
  if (columnMap.descriptionIndex === null || columnMap.quantityIndex === null) {
    return null;
  }

  const descriptionCell = row[columnMap.descriptionIndex] ?? "";
  const quantityCell = row[columnMap.quantityIndex] ?? "";
  const unitCell = columnMap.unitIndex !== null ? row[columnMap.unitIndex] ?? "" : "";
  const codeCell = columnMap.codeIndex !== null ? row[columnMap.codeIndex] ?? "" : "";
  const description = normalizeDescription(descriptionCell, normalizeUnit(unitCell || null));
  const quantity = normalizeQuantity(quantityCell);
  const unit = normalizeUnit(unitCell || null) ?? inferUnitFromText(descriptionCell) ?? inferUnitFromText(row.join(" "));
  const code = normalizeText(codeCell) || null;

  if (description.length < 4) return null;
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (looksLikeBlockLine(description, row.join(" | "), code, unit)) return null;

  return {
    code,
    description,
    unit,
    quantity,
    rawLine: row.filter(Boolean).join(" | "),
    referenceSource: inferReferenceSource(row.join(" | ")),
  };
}

function extractStructuredSpreadsheetSuggestions(rows: string[][]) {
  const columnMap = detectSpreadsheetColumns(rows);
  if (!columnMap) return [];

  const headerRowIndex = rows.findIndex((row) => {
    const matches = [
      columnMap.codeIndex !== null ? scoreHeaderCell(row[columnMap.codeIndex] ?? "") === "code" : false,
      columnMap.descriptionIndex !== null
        ? scoreHeaderCell(row[columnMap.descriptionIndex] ?? "") === "description"
        : false,
      columnMap.unitIndex !== null ? scoreHeaderCell(row[columnMap.unitIndex] ?? "") === "unit" : false,
      columnMap.quantityIndex !== null
        ? scoreHeaderCell(row[columnMap.quantityIndex] ?? "") === "quantity"
        : false,
    ];

    return matches.filter(Boolean).length >= 2;
  });

  const dataRows = rows.slice(headerRowIndex + 1);
  let consecutiveBlankRows = 0;
  const suggestions: ExtractedBudgetItemSuggestion[] = [];

  for (const row of dataRows) {
    const hasContent = row.some((cell) => normalizeText(cell).length > 0);

    if (!hasContent) {
      consecutiveBlankRows += 1;
      if (consecutiveBlankRows >= 3) break;
      continue;
    }

    consecutiveBlankRows = 0;

    const suggestion = parseSpreadsheetSuggestion(row, columnMap);
    if (suggestion) {
      suggestions.push(suggestion);
    }
  }

  return dedupeSuggestions(suggestions);
}

function extractSuggestionsFromLines(lines: string[]) {
  return dedupeSuggestions(
    lines
      .map(normalizeText)
      .filter(Boolean)
      .map(parseSuggestionLine)
      .filter((item): item is ExtractedBudgetItemSuggestion => Boolean(item)),
  );
}

let ocrWorkerPromise: ReturnType<typeof createWorker> | null = null;

async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    const workerPath = path.join(
      process.cwd(),
      "node_modules",
      "tesseract.js",
      "src",
      "worker-script",
      "node",
      "index.js",
    );

    ocrWorkerPromise = createWorker("por+eng", undefined, {
      workerPath,
      logger: () => undefined,
    });
  }

  const worker = await ocrWorkerPromise;
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    preserve_interword_spaces: "1",
  });

  return worker;
}

async function extractSuggestionsFromOcr(parser: PDFParse) {
  const screenshots = await parser.getScreenshot({
    first: 3,
    desiredWidth: 1800,
    imageBuffer: true,
    imageDataUrl: false,
  });
  const worker = await getOcrWorker();
  const ocrLines: string[] = [];

  for (const page of screenshots.pages) {
    const result = await worker.recognize(Buffer.from(page.data));
    ocrLines.push(...result.data.text.split("\n"));
  }

  return extractSuggestionsFromLines(ocrLines);
}

export async function extractBudgetItemSuggestionsFromPdf(fileData: ArrayBuffer | Uint8Array) {
  const parser = new PDFParse({ data: fileData instanceof Uint8Array ? fileData : new Uint8Array(fileData) });

  try {
    const result = await parser.getText();
    const lines = result.text
      .split("\n")
      .map(normalizeText)
      .filter(Boolean);

    const textSuggestions = extractSuggestionsFromLines(lines);
    const needsOcrFallback = textSuggestions.length < 3 || result.text.trim().length < 800;
    const ocrSuggestions = needsOcrFallback ? await extractSuggestionsFromOcr(parser) : [];

    return dedupeSuggestions([...textSuggestions, ...ocrSuggestions]).slice(0, 150);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export async function extractBudgetItemSuggestionsFromSpreadsheet(fileData: ArrayBuffer | Uint8Array) {
  const buffer = fileData instanceof Uint8Array ? fileData : new Uint8Array(fileData);
  const workbook = XLSX.read(buffer, { type: "array" });
  const lines: string[] = [];
  const structuredSuggestions: ExtractedBudgetItemSuggestion[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: false,
      blankrows: false,
      defval: "",
    });
    const normalizedRows = rows.map((row) =>
      row.map((cell) => String(cell ?? "").trim()),
    );

    structuredSuggestions.push(...extractStructuredSpreadsheetSuggestions(normalizedRows));

    for (const row of normalizedRows) {
      const line = row
        .filter(Boolean)
        .join(" ");

      if (line) {
        lines.push(line);
      }
    }
  }

  const fallbackSuggestions = extractSuggestionsFromLines(lines);
  return dedupeSuggestions([...structuredSuggestions, ...fallbackSuggestions]).slice(0, 150);
}
