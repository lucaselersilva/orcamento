import JSZip from "jszip";
import { PDFParse } from "pdf-parse";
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

export interface ExtractedZipDocument {
  path: string;
  file_name: string;
  mime_type: string;
  size: number;
  data: Uint8Array;
}

interface CandidatePdf {
  path: string;
  data: Uint8Array;
  priority: number;
}

const TEXT_EXTENSIONS = [".txt", ".csv", ".xml", ".json", ".html", ".htm", ".md"];
const DATE_LABEL_REGEX =
  /(data\s*base|abertura|sess[aã]o|publica[cç][aã]o|emiss[aã]o)[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/i;
const GENERIC_DATE_REGEX = /\b(\d{2}\/\d{2}\/\d{4})\b/;
const MAX_DETECTED_FILES = 50;
const MAX_PDFS_TO_PARSE = 3;
const MAX_TEXT_SNIPPET = 1800;

function isTextFile(name: string) {
  const lower = name.toLowerCase();
  return TEXT_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function isNestedZip(name: string) {
  return name.toLowerCase().endsWith(".zip");
}

function isSupportedBidDocument(name: string) {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".pdf") ||
    lower.endsWith(".xlsx") ||
    lower.endsWith(".xls") ||
    lower.endsWith(".csv")
  );
}

function detectMimeType(name: string) {
  const lower = name.toLowerCase();

  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
  if (lower.endsWith(".csv")) return "text/csv";

  return "application/octet-stream";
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

function getPdfPriority(path: string) {
  const normalized = sanitizeForAnalysis(path).toLowerCase();
  let score = 0;

  if (normalized.includes("edital")) score += 5;
  if (normalized.includes("concorrencia")) score += 4;
  if (normalized.includes("pregao")) score += 4;
  if (normalized.includes("processo")) score += 4;
  if (normalized.includes("licitacao")) score += 4;
  if (normalized.includes("termo de referencia")) score += 3;
  if (normalized.includes("capa")) score += 2;
  if (normalized.includes("anexo")) score -= 1;
  if (normalized.includes("proposta")) score -= 1;

  return score;
}

async function collectZipEntries(
  zip: JSZip,
  prefix = "",
  source: WorkImportDetectedFile["source"] = "zip_entry",
) {
  const files: WorkImportDetectedFile[] = [];
  const texts: string[] = [];
  const candidatePdfs: CandidatePdf[] = [];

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
      candidatePdfs.push({
        path,
        data,
        priority: getPdfPriority(path),
      });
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
      candidatePdfs.push(...nestedResult.candidatePdfs);
    }
  }

  return { files, texts, candidatePdfs };
}

async function extractPdfTexts(candidatePdfs: CandidatePdf[]) {
  const sortedPdfs = candidatePdfs
    .sort((left, right) => right.priority - left.priority || left.path.localeCompare(right.path))
    .slice(0, MAX_PDFS_TO_PARSE);

  const pdfTexts: string[] = [];

  for (const pdf of sortedPdfs) {
    const parser = new PDFParse({ data: pdf.data });

    try {
      const result = await parser.getText({ first: 3 });
      const text = cleanSnippet(result.text, MAX_TEXT_SNIPPET);

      if (text) {
        pdfTexts.push(`${pdf.path}\n${text}`);
      }
    } catch {
      continue;
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  return pdfTexts;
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
  const normalizedText = sanitizeForAnalysis(sourceText);
  const patterns = [
    /(prefeitura municipal de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(municipio de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(secretaria municipal de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(secretaria de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(governo do estado(?: de)?\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(departamento de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(autarquia\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(camara municipal de\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
    /(servico autonomo\s+.+?)(?=\s+(cnpj|cep|processo|licitatorio|concorrencia|contratante|uasg|objeto|edital)\b|$)/i,
  ];

  for (const pattern of patterns) {
    const match = normalizedText.match(pattern);
    if (match?.[1]) {
      return cleanSnippet(match[1], 120);
    }
  }

  const lines = sourceText
    .split(/\r?\n/)
    .map((line) => sanitizeForAnalysis(line))
    .filter(Boolean);

  const agencyLine = lines.find((line) =>
    [
      "prefeitura municipal",
      "municipio de",
      "secretaria municipal",
      "secretaria de",
      "governo do estado",
      "estado de",
      "departamento de",
      "autarquia",
      "consorcio",
      "companhia",
      "empresa municipal",
      "servico autonomo",
      "superintendencia",
      "fundacao",
      "camara municipal",
    ].some((keyword) => line.toLowerCase().includes(keyword)),
  );

  if (!agencyLine) return null;

  const cleaned = agencyLine
    .replace(/^.*?(prefeitura municipal|municipio de|secretaria municipal|secretaria de|governo do estado|estado de|departamento de|autarquia|consorcio|companhia|empresa municipal|servico autonomo|superintendencia|fundacao|camara municipal)/i, "$1")
    .replace(/\b(processo|licitatorio|concorrencia|contratante|uasg)\b.*$/i, "")
    .trim();

  return cleaned ? cleanSnippet(cleaned, 120) : null;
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
  const normalized = sanitizeForAnalysis(withoutExtension);
  const parts = normalized
    .split(/\s+-\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const relevantParts = parts.filter((part) => {
    const lower = part.toLowerCase();

    if (/^p\d{4,}$/i.test(part)) return false;
    if (/^\d{1,4}[\/._-]?\d{2,4}$/.test(part)) return false;
    if (/^(concorrencia|pregao|tomada|edital)\b/i.test(part)) return false;
    if (/^(pd|proc|processo)\b/i.test(part)) return false;
    if (lower === "zip" || lower === "pdf") return false;

    return true;
  });

  const candidate = (relevantParts.length > 0 ? relevantParts.join(" - ") : normalized)
    .replace(/\b(zip|pdf|xml|json|csv|html|htm)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return candidate ? candidate.replace(/\b\w/g, (char) => char.toUpperCase()) : null;
}

async function collectSupportedDocuments(zip: JSZip, prefix = ""): Promise<ExtractedZipDocument[]> {
  const documents: ExtractedZipDocument[] = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;

    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    const lowerPath = path.toLowerCase();
    const data = await entry.async("uint8array");

    if (isSupportedBidDocument(lowerPath)) {
      documents.push({
        path,
        file_name: path,
        mime_type: detectMimeType(lowerPath),
        size: data.byteLength,
        data,
      });
    }

    if (isNestedZip(lowerPath)) {
      const nested = await JSZip.loadAsync(data);
      const nestedDocuments = await collectSupportedDocuments(nested, path);
      documents.push(...nestedDocuments);
    }
  }

  return documents;
}

export async function extractSupportedBidDocumentsFromZipArrayBuffer(arrayBuffer: ArrayBuffer) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const documents = await collectSupportedDocuments(zip);
  const seenPaths = new Set<string>();

  return documents.filter((document) => {
    if (seenPaths.has(document.path)) return false;
    seenPaths.add(document.path);
    return true;
  });
}

export async function parseZipImport(file: File): Promise<ParsedZipImport> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const collected = await collectZipEntries(zip);
  const pdfTexts = await extractPdfTexts(collected.candidatePdfs);
  const detectedFiles = collected.files.slice(0, MAX_DETECTED_FILES);
  const textCorpus = dedupe([
    file.name,
    ...detectedFiles.map((entry) => entry.path),
    ...collected.texts.map((text) => cleanSnippet(text, 1000)),
    ...pdfTexts,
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
