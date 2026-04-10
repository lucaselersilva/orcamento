import JSZip from "jszip";
import type { WorkImportDetectedFile } from "@/types/domain";

export interface ParsedZipImport {
  extracted_name: string | null;
  extracted_client_agency: string | null;
  extracted_bid_number: string | null;
  extracted_description: string | null;
  extracted_base_date: string | null;
  extracted_reference: string | null;
  extracted_summary: string | null;
  detected_files: WorkImportDetectedFile[];
}

const TEXT_EXTENSIONS = [".txt", ".csv", ".xml", ".json", ".html", ".htm", ".md"];
const DATE_LABEL_REGEX = /(data\s*base|abertura|sess[aã]o|publica[cç][aã]o|emiss[aã]o)[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/i;
const GENERIC_DATE_REGEX = /\b(\d{2}\/\d{2}\/\d{4})\b/;

function isTextFile(name: string) {
  const lower = name.toLowerCase();
  return TEXT_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function isNestedZip(name: string) {
  return name.toLowerCase().endsWith(".zip");
}

function cleanSnippet(text: string, maxLength = 220) {
  return text.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function toIsoDate(value: string | null) {
  if (!value) return null;
  const [day, month, year] = value.split("/");
  if (!day || !month || !year) return null;
  return `${year}-${month}-${day}`;
}

function sanitizeForAnalysis(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupe<T>(values: T[]) {
  return [...new Set(values)];
}

async function collectZipEntries(
  zip: JSZip,
  prefix = "",
  source: WorkImportDetectedFile["source"] = "zip_entry",
) {
  const files: WorkImportDetectedFile[] = [];
  const texts: string[] = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;

    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    const lowerPath = path.toLowerCase();
    const data = await entry.async("uint8array");
    let preview: string | null = null;

    if (isTextFile(lowerPath)) {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(data);
      preview = cleanSnippet(text);
      texts.push(text);
    } else if (lowerPath.endsWith(".pdf")) {
      preview = "Arquivo PDF detectado no pacote.";
    }

    files.push({
      path,
      size: data.byteLength,
      source,
      preview,
    });

    if (isNestedZip(lowerPath)) {
      const nested = await JSZip.loadAsync(data);
      const nestedResult = await collectZipEntries(nested, path, "nested_zip_entry");
      files.push(...nestedResult.files);
      texts.push(...nestedResult.texts);
    }
  }

  return { files, texts };
}

function extractBidNumber(sourceText: string) {
  const normalized = sanitizeForAnalysis(sourceText);
  const patterns = [
    /(concorrencia|pregao|tomada de precos|tomada)\s*(eletronica|presencial)?\s*(n[oº.]*)?\s*([0-9]{1,4}[\/._-]?[0-9]{2,4})/i,
    /(processo|proc)\s*(administrativo)?\s*(n[oº.]*)?\s*([0-9./_-]{4,})/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) {
      return `${match[1]} ${match[4]}`.trim();
    }
  }

  return null;
}

function extractAgency(sourceText: string) {
  const lines = sourceText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const agencyLine = lines.find((line) =>
    /(prefeitura|municipio|secretaria|departamento|companhia|consorcio|autarquia|estado de)/i.test(line),
  );

  return agencyLine ? cleanSnippet(agencyLine, 120) : null;
}

function extractReference(sourceText: string) {
  const normalized = sanitizeForAnalysis(sourceText);
  const match = normalized.match(/(processo|proc)\s*(administrativo)?\s*(n[oº.]*)?\s*([0-9./_-]{4,})/i);
  return match ? match[4] : null;
}

function extractDate(sourceText: string) {
  const labelled = sourceText.match(DATE_LABEL_REGEX);
  if (labelled) return toIsoDate(labelled[2]);

  const generic = sourceText.match(GENERIC_DATE_REGEX);
  return generic ? toIsoDate(generic[1]) : null;
}

function extractNameFromFiles(filePaths: string[]) {
  const preferred = filePaths
    .map((path) => path.split("/").pop() ?? path)
    .find((name) => /(concorrencia|pregao|pavimentacao|obra|edital|reforma|construcao)/i.test(name));

  if (!preferred) return null;

  const withoutExtension = preferred.replace(/\.[^.]+$/, "");
  const normalized = sanitizeForAnalysis(withoutExtension)
    .replace(/\b(zip|pdf|xml|json|csv|html|htm)\b/gi, "")
    .replace(/\b(processo|proc|edital|concorrencia|pregao)\b/gi, "")
    .replace(/\b\d{1,4}[\/._-]?\d{2,4}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return normalized ? normalized.replace(/\b\w/g, (char) => char.toUpperCase()) : null;
}

export async function parseZipImport(file: File): Promise<ParsedZipImport> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const collected = await collectZipEntries(zip);
  const detectedFiles = collected.files.slice(0, 50);
  const textCorpus = dedupe([
    file.name,
    ...detectedFiles.map((entry) => entry.path),
    ...collected.texts.map((text) => cleanSnippet(text, 1000)),
  ]).join("\n");

  const extractedName = extractNameFromFiles(detectedFiles.map((entry) => entry.path));
  const extractedClientAgency = extractAgency(textCorpus);
  const extractedBidNumber = extractBidNumber(textCorpus);
  const extractedReference = extractReference(textCorpus);
  const extractedBaseDate = extractDate(textCorpus);
  const extractedDescription = extractedName
    ? `Importacao ZIP com arquivos relacionados a ${extractedName}. Revise os dados antes de confirmar a obra.`
    : "Importacao ZIP realizada. Revise os dados detectados antes de confirmar a obra.";
  const extractedSummary =
    detectedFiles.length === 0
      ? "Nenhum arquivo legivel foi identificado no ZIP."
      : `Foram identificados ${detectedFiles.length} arquivo(s) no pacote.`;

  return {
    extracted_name: extractedName,
    extracted_client_agency: extractedClientAgency,
    extracted_bid_number: extractedBidNumber,
    extracted_description: extractedDescription,
    extracted_base_date: extractedBaseDate,
    extracted_reference: extractedReference,
    extracted_summary: extractedSummary,
    detected_files: detectedFiles,
  };
}
