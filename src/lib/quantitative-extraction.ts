import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFParse } from "pdf-parse";

export interface ExtractedBudgetItemSuggestion {
  code: string | null;
  description: string;
  unit: string | null;
  quantity: number;
  rawLine: string;
}

PDFParse.setWorker(
  pathToFileURL(path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs")).href,
);

const UNIT_PATTERN =
  /(m2|m3|m²|m³|m|cm|mm|km|un|und|kg|g|t|sc|saco|vb|verba|ls|ls\.|cj|conj|pa|h|dia|dias|mes|mês|gl|l|ha)\b/i;

function normalizeText(text: string) {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "")
    .trim();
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

  return normalized;
}

function parseSuggestionLine(line: string): ExtractedBudgetItemSuggestion | null {
  const normalizedLine = normalizeText(line);

  if (normalizedLine.length < 12) return null;
  if (!/\d/.test(normalizedLine)) return null;

  const quantityMatches = [...normalizedLine.matchAll(/(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:,\d+)?|\d+(?:\.\d+)?)(?!.*\d)/g)];
  const lastQuantity = quantityMatches.at(-1)?.[0];

  if (!lastQuantity) return null;

  const quantity = normalizeQuantity(lastQuantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const quantityIndex = normalizedLine.lastIndexOf(lastQuantity);
  const beforeQuantity = normalizedLine.slice(0, quantityIndex).trim();
  const unitMatch = beforeQuantity.match(new RegExp(`${UNIT_PATTERN.source}$`, "i"));
  const unit = normalizeUnit(unitMatch?.[0] ?? null);

  if (!unit) return null;

  const beforeUnit = beforeQuantity.slice(0, beforeQuantity.length - unitMatch![0].length).trim();
  const codeMatch = beforeUnit.match(/^(\d+(?:\.\d+){0,5}|[A-Z]{1,5}[-./]?\d{1,6})\s+/i);
  const code = codeMatch?.[1] ?? null;
  const description = beforeUnit.replace(/^(\d+(?:\.\d+){0,5}|[A-Z]{1,5}[-./]?\d{1,6})\s+/i, "").trim();

  if (description.length < 4) return null;

  return {
    code,
    description,
    unit,
    quantity,
    rawLine: normalizedLine,
  };
}

function dedupeSuggestions(suggestions: ExtractedBudgetItemSuggestion[]) {
  const seen = new Set<string>();

  return suggestions.filter((suggestion) => {
    const key = `${suggestion.code ?? ""}|${suggestion.description.toLowerCase()}|${suggestion.unit ?? ""}|${suggestion.quantity}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

export async function extractBudgetItemSuggestionsFromPdf(fileData: ArrayBuffer | Uint8Array) {
  const parser = new PDFParse({ data: fileData instanceof Uint8Array ? fileData : new Uint8Array(fileData) });

  try {
    const result = await parser.getText();
    const lines = result.text
      .split("\n")
      .map(normalizeText)
      .filter(Boolean);

    const suggestions = dedupeSuggestions(lines.map(parseSuggestionLine).filter((item): item is ExtractedBudgetItemSuggestion => Boolean(item)));

    return suggestions.slice(0, 150);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}
