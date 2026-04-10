import * as XLSX from "xlsx";
import {
  interpretSpreadsheetWithAI,
  type SpreadsheetAIColumnMapping,
  type SpreadsheetAISheetInterpretation,
} from "@/lib/spreadsheet-ai-interpretation";

export interface StructuredImportedBudgetItem {
  code: string;
  referenceCode: string | null;
  referenceSource: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  unitPrice: number;
  sourceSheet: string;
  isGroup: boolean;
}

export interface StructuredImportedMemory {
  sourceSheet: string;
  itemCode: string;
  itemDescription: string;
  itemUnit: string | null;
  quantity: number | null;
  calculationSummary: string;
  rawRows: string[][];
}

export interface StructuredImportedBdi {
  indirectCostPct: number;
  riskPct: number;
  taxesPct: number;
  profitPct: number;
  adoptedBdiPct: number | null;
  sourceSheet: string | null;
}

export interface StructuredSpreadsheetImportResult {
  budgetItems: StructuredImportedBudgetItem[];
  memories: StructuredImportedMemory[];
  bdi: StructuredImportedBdi | null;
  detectedBudgetSheet: string | null;
  detectedMemorySheets: string[];
  sheetAnalyses: StructuredSpreadsheetSheetAnalysis[];
  importDiagnostics: StructuredSpreadsheetImportDiagnostics | null;
  aiUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  } | null;
  aiEnabled: boolean;
}

export type StructuredSpreadsheetSheetClassification =
  | "budget"
  | "budget_summary"
  | "memory"
  | "bdi"
  | "other";

export interface StructuredSpreadsheetSheetAnalysis {
  sheetName: string;
  classification: StructuredSpreadsheetSheetClassification;
  score: number;
  itemCount: number;
  previewItems: Pick<StructuredImportedBudgetItem, "code" | "description" | "unit" | "quantity">[];
  reasons: string[];
  confidence: number | null;
  interpreter: "heuristic" | "ai";
  columnMapping: StructuredSpreadsheetColumnMapping | null;
  recommended: boolean;
  headerRowIndex: number | null;
  columns: StructuredSpreadsheetColumnOption[];
  sampleRows: string[][];
}

export interface StructuredSpreadsheetColumnMapping {
  itemCodeIndex: number | null;
  referenceCodeIndex: number | null;
  referenceSourceIndex: number | null;
  descriptionIndex: number | null;
  unitIndex: number | null;
  quantityIndex: number | null;
  unitPriceIndex: number | null;
  ignoreFromIndex: number | null;
}

export interface StructuredSpreadsheetColumnOption {
  index: number;
  label: string;
  sampleValues: string[];
}

export interface StructuredSpreadsheetImportDiagnostics {
  sheetName: string;
  consideredRows: number;
  importedRows: number;
  skippedGroupRows: number;
  skippedMissingDescriptionRows: number;
  skippedWeakRows: number;
}

interface BudgetHeaderMap {
  codeIndex: number;
  descriptionIndex: number;
  unitIndex: number | null;
  quantityIndex: number | null;
  costUnitIndex: number | null;
}

interface BudgetSheetExtraction {
  items: StructuredImportedBudgetItem[];
  headerScore: number;
  reasons: string[];
  headerRowIndex: number | null;
  detectedMapping: StructuredSpreadsheetColumnMapping | null;
}

interface SheetSnapshot {
  sheetName: string;
  rows: string[][];
}

function normalizeText(value: string) {
  return String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function normalizeLoose(value: string) {
  return normalizeText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function resolveSheetName(sheetNames: string[], selectedSheetName?: string | null) {
  const trimmed = selectedSheetName?.trim();
  if (!trimmed) return null;

  const exact = sheetNames.find((sheetName) => sheetName === trimmed);
  if (exact) return exact;

  const normalizedTarget = normalizeLoose(trimmed);
  return sheetNames.find((sheetName) => normalizeLoose(sheetName) === normalizedTarget) ?? null;
}

function parseNumber(value: string | number | null | undefined) {
  const normalized = String(value ?? "")
    .replace(/\s+/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePercent(value: string) {
  const match = normalizeText(value).match(/-?\d+(?:[.,]\d+)?%?/);
  if (!match) return null;
  return parseNumber(match[0].replace("%", ""));
}

function isItemCode(value: string) {
  return /^\d+(?:\.\d+){0,4}$/.test(normalizeText(value));
}

function getParentCode(code: string) {
  const parts = code.split(".");
  if (parts.length === 1) return null;
  if (parts.length === 2) return `${parts[0]}.0`;
  return parts.slice(0, -1).join(".");
}

function findBudgetHeader(rows: string[][]) {
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex += 1) {
    const row = rows[rowIndex];
    const map: BudgetHeaderMap = {
      codeIndex: -1,
      descriptionIndex: -1,
      unitIndex: null,
      quantityIndex: null,
      costUnitIndex: null,
    };

    row.forEach((cell, index) => {
      const value = normalizeLoose(cell);
      if (value === "item") map.codeIndex = index;
      if (value.includes("descricao")) map.descriptionIndex = index;
      if (value.includes("unidade") || value === "un") map.unitIndex = index;
      if (value.includes("quant")) map.quantityIndex = index;
      if (value.includes("custo unit") || value.includes("valor unitario") || value.includes("preco unitario")) {
        map.costUnitIndex = index;
      }
    });

    const score =
      (map.codeIndex >= 0 ? 2 : 0) +
      (map.descriptionIndex >= 0 ? 3 : 0) +
      (map.unitIndex !== null ? 1 : 0) +
      (map.quantityIndex !== null ? 2 : 0) +
      (map.costUnitIndex !== null ? 2 : 0);

    if (score >= 7) {
      return { rowIndex, map, score };
    }
  }

  return null;
}

function extractBudgetItemsFromSheet(sheetName: string, rows: string[][]): BudgetSheetExtraction {
  const header = findBudgetHeader(rows);
  if (!header) {
    return { items: [], headerScore: 0, reasons: [], headerRowIndex: null, detectedMapping: null };
  }

  const items: StructuredImportedBudgetItem[] = [];
  const { rowIndex, map } = header;

  for (const row of rows.slice(rowIndex + 1)) {
    const code = normalizeText(row[map.codeIndex] ?? "");
    if (!isItemCode(code)) continue;

    const description = normalizeText(row[map.descriptionIndex] ?? "");
    if (!description) continue;

    const unit = map.unitIndex !== null ? normalizeText(row[map.unitIndex] ?? "") || null : null;
    const quantity = map.quantityIndex !== null ? parseNumber(row[map.quantityIndex] ?? "") ?? 0 : 0;
    const unitPrice = map.costUnitIndex !== null ? parseNumber(row[map.costUnitIndex] ?? "") ?? 0 : 0;
    const isGroup = code.endsWith(".0");

    items.push({
      code,
      referenceCode: null,
      referenceSource: null,
      description,
      unit,
      quantity: isGroup ? 0 : quantity,
      unitPrice: isGroup ? 0 : unitPrice,
      sourceSheet: sheetName,
      isGroup,
    });
  }

  const reasons = ["Cabecalho com colunas estruturadas de item/descricao/unidade/quantidade."];

  return {
    items,
    headerScore: header.score,
    reasons,
    headerRowIndex: rowIndex,
    detectedMapping: {
      itemCodeIndex: map.codeIndex >= 0 ? map.codeIndex : null,
      referenceCodeIndex: null,
      referenceSourceIndex: null,
      descriptionIndex: map.descriptionIndex >= 0 ? map.descriptionIndex : null,
      unitIndex: map.unitIndex,
      quantityIndex: map.quantityIndex,
      ignoreFromIndex: map.costUnitIndex,
      unitPriceIndex: map.costUnitIndex,
    },
  };
}

function parseAiMappedItemCode(value: string) {
  const normalized = normalizeText(value);
  return isItemCode(normalized) ? normalized : null;
}

function extractBudgetItemsWithAiMapping(
  sheetName: string,
  rows: string[][],
  mapping: StructuredSpreadsheetColumnMapping,
) {
  if (mapping.descriptionIndex === null || mapping.quantityIndex === null) {
    return [] as StructuredImportedBudgetItem[];
  }

  const items: StructuredImportedBudgetItem[] = [];
  const dataRows = rows.slice(1);

  for (const row of dataRows) {
    const slicedRow = mapping.ignoreFromIndex !== null ? row.slice(0, mapping.ignoreFromIndex) : row;
    const description = normalizeText(slicedRow[mapping.descriptionIndex] ?? "");
    const quantity = parseNumber(slicedRow[mapping.quantityIndex] ?? "");

    if (!description || !Number.isFinite(quantity ?? null) || (quantity ?? 0) <= 0) continue;

    const code = mapping.itemCodeIndex !== null ? parseAiMappedItemCode(slicedRow[mapping.itemCodeIndex] ?? "") : null;
    const referenceCode =
      mapping.referenceCodeIndex !== null ? normalizeText(slicedRow[mapping.referenceCodeIndex] ?? "") || null : null;
    const referenceSource =
      mapping.referenceSourceIndex !== null ? normalizeText(slicedRow[mapping.referenceSourceIndex] ?? "") || null : null;
    const unit = mapping.unitIndex !== null ? normalizeText(slicedRow[mapping.unitIndex] ?? "") || null : null;
    const isGroup = code ? code.endsWith(".0") : false;

    items.push({
      code: code ?? referenceCode ?? description.slice(0, 24),
      referenceCode,
      referenceSource,
      description,
      unit,
      quantity: isGroup ? 0 : (quantity ?? 0),
      unitPrice: 0,
      sourceSheet: sheetName,
      isGroup,
    });
  }

  return items;
}

function extractBdiFromRows(sheetName: string, rows: string[][]): StructuredImportedBdi | null {
  const flattened = rows.flat().map(normalizeText).filter(Boolean);
  if (!flattened.some((cell) => normalizeLoose(cell).includes("bdi"))) {
    return null;
  }

  let guaranteeInsurance = 0;
  let financialExpenses = 0;
  let administrativeCenter = 0;
  let risk = 0;
  let taxes = 0;
  let profit = 0;
  let adoptedBdiPct: number | null = null;

  for (const row of rows) {
    const joined = row.map(normalizeText).join(" | ");
    const normalizedJoined = normalizeLoose(joined);
    const percentValues = row
      .map((cell) => parsePercent(cell))
      .filter((value): value is number => value !== null);

    const lastPercent = percentValues.at(-1) ?? null;
    if (lastPercent === null) continue;

    if (normalizedJoined.includes("garantia") || normalizedJoined.includes("seguro")) guaranteeInsurance = lastPercent;
    else if (normalizedJoined.includes("despesas financeiras")) financialExpenses = lastPercent;
    else if (normalizedJoined.includes("administracao central")) administrativeCenter = lastPercent;
    else if (normalizedJoined.includes("risco")) risk = lastPercent;
    else if (normalizedJoined.includes("tributos")) taxes = lastPercent;
    else if (normalizedJoined.includes("lucro")) profit = lastPercent;
    else if (normalizedJoined.includes("bdi proposto")) adoptedBdiPct = lastPercent;
  }

  const hasAnyValue =
    guaranteeInsurance > 0 ||
    financialExpenses > 0 ||
    administrativeCenter > 0 ||
    risk > 0 ||
    taxes > 0 ||
    profit > 0 ||
    adoptedBdiPct !== null;

  if (!hasAnyValue) return null;

  return {
    indirectCostPct: Number((guaranteeInsurance + financialExpenses + administrativeCenter).toFixed(2)),
    riskPct: Number(risk.toFixed(2)),
    taxesPct: Number(taxes.toFixed(2)),
    profitPct: Number(profit.toFixed(2)),
    adoptedBdiPct: adoptedBdiPct !== null ? Number(adoptedBdiPct.toFixed(2)) : null,
    sourceSheet: sheetName,
  };
}

function extractMemoryFromSheet(sheetName: string, rows: string[][]): StructuredImportedMemory | null {
  const normalizedRows = rows.map((row) => row.map(normalizeText));
  const containsMemory = normalizedRows.some((row) =>
    row.some((cell) => normalizeLoose(cell).includes("memoria de calculo")),
  );

  if (!containsMemory) return null;

  const itemRow = normalizedRows.find((row) => isItemCode(row[0] ?? ""));
  if (!itemRow) return null;

  const itemCode = normalizeText(itemRow[0]);
  const itemDescription = normalizeText(itemRow.find((cell, index) => index > 0 && cell.length > 0) ?? "");
  const itemUnit = normalizeText(itemRow.at(-1) ?? "") || null;
  const totalRow = normalizedRows.find((row) => normalizeLoose(row[0] ?? "").startsWith("total"));
  const quantity = totalRow ? parseNumber(totalRow.at(-1) ?? "") : null;
  const summary = quantity !== null ? `${quantity} ${itemUnit || "un"}` : itemDescription;

  return {
    sourceSheet: sheetName,
    itemCode,
    itemDescription,
    itemUnit,
    quantity,
    calculationSummary: summary,
    rawRows: normalizedRows.slice(0, 20),
  };
}

function getSheetNameSignals(sheetName: string) {
  const normalized = normalizeLoose(sheetName);
  const reasons: string[] = [];
  let scoreAdjustment = 0;
  let classificationHint: StructuredSpreadsheetSheetClassification | null = null;

  if (/(resumo|resumido|sintetico|consolidado)/i.test(normalized)) {
    scoreAdjustment -= 8;
    classificationHint = "budget_summary";
    reasons.push("Nome da aba indica resumo/sintese, entao ela perde prioridade para importacao de itens.");
  }

  if (/(orcamento|planilha|composicao|servicos)/i.test(normalized)) {
    scoreAdjustment += 4;
    reasons.push("Nome da aba sugere planilha principal de orcamento.");
  }

  if (/(memoria|calculo|quantitativo)/i.test(normalized)) {
    classificationHint = "memory";
    reasons.push("Nome da aba sugere memoria de calculo.");
  }

  if (/\bbdi\b/i.test(normalized)) {
    classificationHint = "bdi";
    reasons.push("Nome da aba sugere composicao de BDI.");
  }

  return { scoreAdjustment, reasons, classificationHint };
}

function getFallbackHeaderRowIndex(rows: string[][]) {
  let bestIndex = 0;
  let bestScore = -1;

  for (let index = 0; index < Math.min(rows.length, 8); index += 1) {
    const row = rows[index] ?? [];
    const filledCells = row.filter((cell) => normalizeText(cell).length > 0).length;
    if (filledCells > bestScore) {
      bestScore = filledCells;
      bestIndex = index;
    }
  }

  return bestIndex;
}

function buildColumnOptions(rows: string[][], headerRowIndex: number | null) {
  const safeHeaderRowIndex = headerRowIndex ?? getFallbackHeaderRowIndex(rows);
  const headerRow = rows[safeHeaderRowIndex] ?? [];
  const maxColumns = Math.max(
    headerRow.length,
    ...rows.slice(safeHeaderRowIndex, safeHeaderRowIndex + 8).map((row) => row.length),
    0,
  );

  const columns: StructuredSpreadsheetColumnOption[] = [];

  for (let index = 0; index < maxColumns; index += 1) {
    const rawHeader = normalizeText(headerRow[index] ?? "");
    const label = rawHeader || `Coluna ${index + 1}`;
    const sampleValues = rows
      .slice(safeHeaderRowIndex + 1, safeHeaderRowIndex + 6)
      .map((row) => normalizeText(row[index] ?? ""))
      .filter(Boolean)
      .slice(0, 3);

    columns.push({
      index,
      label,
      sampleValues,
    });
  }

  return columns;
}

function looksLikeSummaryOrGroupRow(description: string, quantity: number, unit: string | null) {
  const normalized = normalizeLoose(description);
  if (
    /(subtotal|total geral|total\b|resumo|bdi\b|encargos|administracao local|administracao da obra|preco total|valor total)/i.test(
      normalized,
    )
  ) {
    return true;
  }

  const uppercaseRatio =
    description.length > 0
      ? description.replace(/[^A-Z]/g, "").length / Math.max(description.replace(/[^A-Za-z]/g, "").length, 1)
      : 0;

  return !unit && quantity <= 1 && (uppercaseRatio > 0.75 || description.length < 90);
}

function extractBudgetItemsWithManualMapping(
  sheetName: string,
  rows: string[][],
  mapping: StructuredSpreadsheetColumnMapping,
  dataStartRowIndex: number,
  skipGroupLikeRows: boolean,
) {
  if (mapping.descriptionIndex === null) {
    return {
      items: [] as StructuredImportedBudgetItem[],
      diagnostics: {
        sheetName,
        consideredRows: 0,
        importedRows: 0,
        skippedGroupRows: 0,
        skippedMissingDescriptionRows: 0,
        skippedWeakRows: 0,
      } satisfies StructuredSpreadsheetImportDiagnostics,
    };
  }

  const items: StructuredImportedBudgetItem[] = [];
  let consideredRows = 0;
  let skippedGroupRows = 0;
  let skippedMissingDescriptionRows = 0;
  let skippedWeakRows = 0;

  for (const row of rows.slice(dataStartRowIndex)) {
    consideredRows += 1;
    const description = normalizeText(row[mapping.descriptionIndex] ?? "");
    if (!description) {
      skippedMissingDescriptionRows += 1;
      continue;
    }

    const quantity = mapping.quantityIndex !== null ? parseNumber(row[mapping.quantityIndex] ?? "") ?? 0 : 0;
    const unit = mapping.unitIndex !== null ? normalizeText(row[mapping.unitIndex] ?? "") || null : null;
    const unitPrice = mapping.unitPriceIndex !== null ? parseNumber(row[mapping.unitPriceIndex] ?? "") ?? 0 : 0;
    const parsedItemCode =
      mapping.itemCodeIndex !== null ? parseAiMappedItemCode(row[mapping.itemCodeIndex] ?? "") : null;
    const referenceCode =
      mapping.referenceCodeIndex !== null ? normalizeText(row[mapping.referenceCodeIndex] ?? "") || null : null;
    const referenceSource =
      mapping.referenceSourceIndex !== null ? normalizeText(row[mapping.referenceSourceIndex] ?? "") || null : null;

    const isGroup = parsedItemCode ? parsedItemCode.endsWith(".0") : looksLikeSummaryOrGroupRow(description, quantity, unit);
    if (skipGroupLikeRows && isGroup) {
      skippedGroupRows += 1;
      continue;
    }

    if (!parsedItemCode && !referenceCode && quantity <= 0 && !unit && description.length < 8) {
      skippedWeakRows += 1;
      continue;
    }

    items.push({
      code: parsedItemCode ?? referenceCode ?? description.slice(0, 24),
      referenceCode,
      referenceSource,
      description,
      unit,
      quantity: isGroup ? 0 : quantity,
      unitPrice: isGroup ? 0 : unitPrice,
      sourceSheet: sheetName,
      isGroup,
    });
  }

  return {
    items,
    diagnostics: {
      sheetName,
      consideredRows,
      importedRows: items.length,
      skippedGroupRows,
      skippedMissingDescriptionRows,
      skippedWeakRows,
    } satisfies StructuredSpreadsheetImportDiagnostics,
  };
}

function analyzeSheet(sheetName: string, rows: string[][]): {
  analysis: StructuredSpreadsheetSheetAnalysis;
  budgetItems: StructuredImportedBudgetItem[];
  memory: StructuredImportedMemory | null;
  bdi: StructuredImportedBdi | null;
} {
  const budgetExtraction = extractBudgetItemsFromSheet(sheetName, rows);
  const memory = extractMemoryFromSheet(sheetName, rows);
  const bdi = extractBdiFromRows(sheetName, rows);
  const nameSignals = getSheetNameSignals(sheetName);

  let classification: StructuredSpreadsheetSheetClassification = "other";
  if (nameSignals.classificationHint) {
    classification = nameSignals.classificationHint;
  }
  if (budgetExtraction.items.length > 0 && classification === "other") {
    classification = "budget";
  }
  if (memory && classification !== "bdi") {
    classification = "memory";
  }
  if (bdi) {
    classification = "bdi";
  }
  if (budgetExtraction.items.length > 0 && /(resumo|resumido|sintetico|consolidado)/i.test(normalizeLoose(sheetName))) {
    classification = "budget_summary";
  }

  const rowsWithUnit = budgetExtraction.items.filter((item) => item.unit).length;
  const rowsWithQuantity = budgetExtraction.items.filter((item) => item.quantity > 0).length;
  const groupRows = budgetExtraction.items.filter((item) => item.isGroup).length;
  const detailRows = budgetExtraction.items.length - groupRows;

  let score = budgetExtraction.headerScore + budgetExtraction.items.length;
  score += rowsWithUnit * 0.5;
  score += rowsWithQuantity * 0.5;
  score += detailRows;
  score -= groupRows * 0.35;
  score += nameSignals.scoreAdjustment;

  const reasons = [
    ...budgetExtraction.reasons,
    ...nameSignals.reasons,
  ];

  if (detailRows > 0) reasons.push(`${detailRows} linha(s) parecem itens detalhados.`);
  if (groupRows > 0) reasons.push(`${groupRows} linha(s) parecem grupos/resumos.`);
  if (rowsWithUnit > 0) reasons.push(`${rowsWithUnit} linha(s) possuem unidade preenchida.`);
  if (rowsWithQuantity > 0) reasons.push(`${rowsWithQuantity} linha(s) possuem quantidade preenchida.`);

  return {
    analysis: {
      sheetName,
      classification,
      score,
      itemCount: budgetExtraction.items.length,
      previewItems: budgetExtraction.items.slice(0, 5).map((item) => ({
        code: item.code,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
      })),
      reasons,
      confidence: null,
      interpreter: "heuristic",
      columnMapping: budgetExtraction.detectedMapping,
      recommended: false,
      headerRowIndex: budgetExtraction.headerRowIndex,
      columns: buildColumnOptions(rows, budgetExtraction.headerRowIndex),
        sampleRows: rows.slice(0, 120).map((row) => row.slice(0, 30)),
    },
    budgetItems: budgetExtraction.items,
    memory,
    bdi,
  };
}

function toStructuredMapping(mapping: SpreadsheetAIColumnMapping | null): StructuredSpreadsheetColumnMapping | null {
  if (!mapping) return null;

  return {
    itemCodeIndex: mapping.itemCodeIndex,
    referenceCodeIndex: mapping.referenceCodeIndex,
    referenceSourceIndex: mapping.referenceSourceIndex,
    descriptionIndex: mapping.descriptionIndex,
    unitIndex: mapping.unitIndex,
    quantityIndex: mapping.quantityIndex,
    unitPriceIndex: null,
    ignoreFromIndex: mapping.ignoreFromIndex,
  };
}

function mergeWithAiInterpretation(
  heuristic: StructuredSpreadsheetSheetAnalysis,
  aiInterpretation: SpreadsheetAISheetInterpretation | undefined,
) {
  if (!aiInterpretation) {
    return heuristic;
  }

  return {
    ...heuristic,
    classification: aiInterpretation.sheetType,
    score: Math.max(heuristic.score, aiInterpretation.confidence * 100),
    reasons: [...aiInterpretation.reasons, ...heuristic.reasons].slice(0, 8),
    confidence: aiInterpretation.confidence,
    interpreter: "ai" as const,
    columnMapping: toStructuredMapping(aiInterpretation.mapping),
  };
}

export async function parseStructuredBidSpreadsheet(
  fileData: ArrayBuffer | Uint8Array,
  options?: {
    selectedSheetName?: string | null;
    useAI?: boolean;
    overrideMapping?: StructuredSpreadsheetColumnMapping | null;
    headerRowIndex?: number | null;
    skipGroupLikeRows?: boolean;
  },
) {
  const buffer = fileData instanceof Uint8Array ? fileData : new Uint8Array(fileData);
  const workbook = XLSX.read(buffer, { type: "array" });
  const resolvedSelectedSheetName = resolveSheetName(workbook.SheetNames, options?.selectedSheetName);
  const manualTargetSheetName =
    options?.overrideMapping
      ? (resolvedSelectedSheetName || workbook.SheetNames[0] || null)
      : null;
  const sheetSnapshots: SheetSnapshot[] = [];
  const rowsBySheet = new Map<string, string[][]>();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils
      .sheet_to_json<(string | number | null)[]>(sheet, {
        header: 1,
        raw: false,
        blankrows: false,
        defval: "",
      })
      .map((row) => row.map((cell) => normalizeText(String(cell ?? ""))));

    rowsBySheet.set(sheetName, rows);
    sheetSnapshots.push({
      sheetName,
      rows: rows.slice(0, 25).map((row) => row.slice(0, 12)),
    });
  }

  const aiWorkbookInterpretation = options?.useAI ? await interpretSpreadsheetWithAI(sheetSnapshots) : null;
  const aiBySheet = new Map((aiWorkbookInterpretation?.sheets ?? []).map((sheet) => [sheet.sheetName, sheet]));
  const budgetSheetCandidates: { name: string; items: StructuredImportedBudgetItem[]; score: number }[] = [];
  const memorySheets: StructuredImportedMemory[] = [];
  let bdi: StructuredImportedBdi | null = null;
  const sheetAnalyses: StructuredSpreadsheetSheetAnalysis[] = [];
  let importDiagnostics: StructuredSpreadsheetImportDiagnostics | null = null;

  for (const sheetName of workbook.SheetNames) {
    const rows = rowsBySheet.get(sheetName);
    if (!rows) continue;

    const aiInterpretation = aiBySheet.get(sheetName);
    const { analysis, budgetItems: heuristicBudgetItems, memory, bdi: detectedBdi } = analyzeSheet(sheetName, rows);
    const mergedAnalysis = mergeWithAiInterpretation(analysis, aiInterpretation);
    mergedAnalysis.recommended = aiWorkbookInterpretation?.recommendedBudgetSheetName === sheetName;
    sheetAnalyses.push(mergedAnalysis);

    const useManualMapping = manualTargetSheetName === sheetName && options?.overrideMapping;
    const manualExtraction = useManualMapping
      ? extractBudgetItemsWithManualMapping(
          sheetName,
          rows,
          options.overrideMapping!,
          (options.headerRowIndex ?? mergedAnalysis.headerRowIndex ?? 0) + 1,
          options.skipGroupLikeRows ?? true,
        )
      : null;
    const budgetItems = manualExtraction
      ? manualExtraction.items
      : mergedAnalysis.columnMapping && mergedAnalysis.classification !== "budget_summary"
        ? extractBudgetItemsWithAiMapping(sheetName, rows, mergedAnalysis.columnMapping)
        : heuristicBudgetItems;

    if (manualExtraction && manualTargetSheetName === sheetName) {
      importDiagnostics = manualExtraction.diagnostics;
    }

    if (budgetItems.length > 0) {
      budgetSheetCandidates.push({ name: sheetName, items: budgetItems, score: mergedAnalysis.score });
    }

    if (memory) memorySheets.push(memory);
    if (!bdi && detectedBdi) bdi = detectedBdi;
  }

  const chosenBudgetSheet = manualTargetSheetName
    ? budgetSheetCandidates.find((candidate) => candidate.name === manualTargetSheetName) ?? null
    : resolvedSelectedSheetName
      ? budgetSheetCandidates.find((candidate) => candidate.name === resolvedSelectedSheetName) ?? null
    : aiWorkbookInterpretation?.recommendedBudgetSheetName
      ? budgetSheetCandidates.find((candidate) => candidate.name === aiWorkbookInterpretation.recommendedBudgetSheetName) ??
        budgetSheetCandidates.sort((left, right) => right.score - left.score || right.items.length - left.items.length)[0] ??
        null
      : budgetSheetCandidates.sort((left, right) => right.score - left.score || right.items.length - left.items.length)[0] ?? null;

  return {
    budgetItems: chosenBudgetSheet?.items ?? [],
    memories: memorySheets,
    bdi,
    detectedBudgetSheet: chosenBudgetSheet?.name ?? null,
    detectedMemorySheets: memorySheets.map((memory) => memory.sourceSheet),
    sheetAnalyses: sheetAnalyses.sort((left, right) => right.score - left.score || left.sheetName.localeCompare(right.sheetName)),
    importDiagnostics,
    aiUsage: aiWorkbookInterpretation?.usage ?? null,
    aiEnabled: Boolean(options?.useAI),
  } satisfies StructuredSpreadsheetImportResult;
}

export function sortBudgetItemsForImport(items: StructuredImportedBudgetItem[]) {
  return [...items].sort((left, right) => {
    const leftDepth = left.code.split(".").length;
    const rightDepth = right.code.split(".").length;
    if (leftDepth !== rightDepth) return leftDepth - rightDepth;
    return left.code.localeCompare(right.code, "pt-BR", { numeric: true });
  });
}

export function getBudgetParentCode(code: string) {
  return getParentCode(code);
}
