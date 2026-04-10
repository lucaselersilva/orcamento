"use client";

import { useEffect, useMemo, useState } from "react";
import { importStructuredSpreadsheetAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type {
  StructuredSpreadsheetColumnMapping,
  StructuredSpreadsheetColumnOption,
  StructuredSpreadsheetSheetAnalysis,
} from "@/lib/spreadsheet-structured-import";

export interface StructuredSpreadsheetImportOptionV3 {
  documentId: string;
  fileName: string;
  fileLabel: string;
  fileKind: "xlsx" | "xls" | "csv" | "other";
  analyses: StructuredSpreadsheetSheetAnalysis[];
  suggestedSheetName: string | null;
  aiUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  } | null;
}

type MappingField =
  | "itemCodeIndex"
  | "referenceCodeIndex"
  | "referenceSourceIndex"
  | "descriptionIndex"
  | "unitIndex"
  | "quantityIndex"
  | "unitPriceIndex"
  | "ignoreFromIndex";

const FIELD_LABELS: Array<{ key: MappingField; label: string; required?: boolean }> = [
  { key: "itemCodeIndex", label: "Codigo do item" },
  { key: "referenceCodeIndex", label: "Codigo de referencia" },
  { key: "referenceSourceIndex", label: "Fonte / banco" },
  { key: "descriptionIndex", label: "Descricao", required: true },
  { key: "unitIndex", label: "Unidade" },
  { key: "quantityIndex", label: "Quantidade", required: true },
  { key: "unitPriceIndex", label: "Preco unitario" },
  { key: "ignoreFromIndex", label: "Ignorar colunas a partir de" },
];

function buildInitialMapping(sheet: StructuredSpreadsheetSheetAnalysis | null): StructuredSpreadsheetColumnMapping {
  return (
    sheet?.columnMapping ?? {
      itemCodeIndex: null,
      referenceCodeIndex: null,
      referenceSourceIndex: null,
      descriptionIndex: null,
      unitIndex: null,
      quantityIndex: null,
      unitPriceIndex: null,
      ignoreFromIndex: null,
    }
  );
}

function rowPreview(row: string[]) {
  const content = row.filter(Boolean).slice(0, 8).join(" | ") || "Linha vazia";
  return content.length > 140 ? `${content.slice(0, 140)}...` : content;
}

function parseNumber(value: string) {
  const normalized = String(value ?? "")
    .replace(/\s+/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeCell(value: string) {
  return String(value ?? "").trim();
}

function looksLikeGroupOrSummary(description: string, quantity: number, unit: string | null) {
  const normalized = description
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (
    /(subtotal|total geral|total\b|resumo|bdi\b|encargos|administracao local|administracao da obra|preco total|valor total)/i.test(
      normalized,
    )
  ) {
    return true;
  }

  const lettersOnly = description.replace(/[^A-Za-z]/g, "");
  const uppercaseRatio =
    description.length > 0
      ? description.replace(/[^A-Z]/g, "").length / Math.max(lettersOnly.length, 1)
      : 0;

  return !unit && quantity <= 1 && (uppercaseRatio > 0.75 || description.length < 90);
}

function buildManualPreview(
  sampleRows: string[][],
  mapping: StructuredSpreadsheetColumnMapping,
  headerRowIndex: number,
  skipGroupRows: boolean,
) {
  const rows = sampleRows.slice(headerRowIndex + 1);
  const preview = [];

  for (const row of rows) {
    const description =
      mapping.descriptionIndex !== null ? normalizeCell(row[mapping.descriptionIndex] ?? "") : "";
    if (!description) continue;

    const quantity =
      mapping.quantityIndex !== null ? parseNumber(row[mapping.quantityIndex] ?? "") ?? 0 : 0;
    const unit = mapping.unitIndex !== null ? normalizeCell(row[mapping.unitIndex] ?? "") || null : null;
    const unitPrice =
      mapping.unitPriceIndex !== null ? parseNumber(row[mapping.unitPriceIndex] ?? "") ?? 0 : 0;
    const code = mapping.itemCodeIndex !== null ? normalizeCell(row[mapping.itemCodeIndex] ?? "") : "";
    const source =
      mapping.referenceSourceIndex !== null ? normalizeCell(row[mapping.referenceSourceIndex] ?? "") || null : null;
    const isGroup = code ? code.endsWith(".0") : looksLikeGroupOrSummary(description, quantity, unit);

    if (skipGroupRows && isGroup) continue;

    preview.push({
      code,
      description,
      unit,
      quantity,
      unitPrice,
      source,
    });

    if (preview.length >= 8) break;
  }

  return preview;
}

function ColumnSelect({
  name,
  label,
  columns,
  value,
  onChange,
}: {
  name: string;
  label: string;
  columns: StructuredSpreadsheetColumnOption[];
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select
        id={name}
        className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        value={value === null ? "" : String(value)}
        onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
      >
        <option value="">Nao mapear</option>
        {columns.map((column) => (
          <option key={column.index} value={column.index}>
            {column.label} {column.sampleValues[0] ? `• ex.: ${column.sampleValues[0]}` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

export function StructuredSpreadsheetMappingForm({
  workId,
  options,
  aiEnabled,
  aiAvailable,
  aiTotalUsage,
}: {
  workId: string;
  options: StructuredSpreadsheetImportOptionV3[];
  aiEnabled: boolean;
  aiAvailable: boolean;
  aiTotalUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  } | null;
}) {
  const [selectedDocumentId, setSelectedDocumentId] = useState(options[0]?.documentId ?? "");
  const storageKey = `orcafacil:structured-import:${workId}`;
  const currentDocument = useMemo(
    () => options.find((option) => option.documentId === selectedDocumentId) ?? options[0] ?? null,
    [options, selectedDocumentId],
  );
  const availableSheets = currentDocument?.analyses ?? [];
  const [selectedSheetName, setSelectedSheetName] = useState(
    currentDocument?.suggestedSheetName ?? availableSheets[0]?.sheetName ?? "",
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedRaw = window.localStorage.getItem(storageKey);
    if (!savedRaw) return;

    try {
      const saved = JSON.parse(savedRaw) as { documentId?: string; sheetName?: string };
      if (saved.documentId && options.some((option) => option.documentId === saved.documentId)) {
        setSelectedDocumentId(saved.documentId);
      }
      if (saved.sheetName) {
        setSelectedSheetName(saved.sheetName);
      }
    } catch {}
  }, [options, storageKey]);

  useEffect(() => {
    const savedRaw = typeof window !== "undefined" ? window.localStorage.getItem(storageKey) : null;
    let savedSheetName: string | null = null;
    if (savedRaw) {
      try {
        const saved = JSON.parse(savedRaw) as { documentId?: string; sheetName?: string };
        if (saved.documentId === currentDocument?.documentId && saved.sheetName) {
          savedSheetName = saved.sheetName;
        }
      } catch {}
    }

    setSelectedSheetName(savedSheetName ?? currentDocument?.suggestedSheetName ?? availableSheets[0]?.sheetName ?? "");
  }, [currentDocument, availableSheets]);

  const currentSheet =
    currentDocument?.analyses.find((analysis) => analysis.sheetName === selectedSheetName) ??
    currentDocument?.analyses[0] ??
    null;

  const [headerRowIndex, setHeaderRowIndex] = useState(currentSheet?.headerRowIndex ?? 0);
  const [skipGroupRows, setSkipGroupRows] = useState(true);
  const [mapping, setMapping] = useState<StructuredSpreadsheetColumnMapping>(buildInitialMapping(currentSheet));

  useEffect(() => {
    setHeaderRowIndex(currentSheet?.headerRowIndex ?? 0);
    setMapping(buildInitialMapping(currentSheet));
    setSkipGroupRows(true);
  }, [currentSheet]);

  useEffect(() => {
    if (typeof window === "undefined" || !currentDocument?.documentId) return;
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        documentId: currentDocument.documentId,
        sheetName: selectedSheetName,
      }),
    );
  }, [currentDocument?.documentId, selectedSheetName, storageKey]);

  const previewRows = useMemo(
    () => (currentSheet ? buildManualPreview(currentSheet.sampleRows, mapping, headerRowIndex, skipGroupRows) : []),
    [currentSheet, mapping, headerRowIndex, skipGroupRows],
  );
  const headerRowOptions = useMemo(
    () =>
      (currentSheet?.sampleRows ?? []).slice(0, 25).map((row, index) => ({
        index,
        label: `Linha ${index + 1} • ${rowPreview(row)}`,
      })),
    [currentSheet],
  );

  return (
    <form action={importStructuredSpreadsheetAction} className="grid gap-5 rounded-3xl border border-dashed p-5">
      <input type="hidden" name="work_id" value={workId} />
      <input type="hidden" name="use_ai" value={aiEnabled ? "true" : "false"} />
      <input type="hidden" name="header_row_index" value={String(headerRowIndex)} />
      <input type="hidden" name="sheet_name" value={selectedSheetName} />
      <input type="hidden" name="skip_group_rows" value={skipGroupRows ? "true" : "false"} />
      <input type="hidden" name="item_code_index" value={mapping.itemCodeIndex === null ? "" : String(mapping.itemCodeIndex)} />
      <input
        type="hidden"
        name="reference_code_index"
        value={mapping.referenceCodeIndex === null ? "" : String(mapping.referenceCodeIndex)}
      />
      <input
        type="hidden"
        name="reference_source_index"
        value={mapping.referenceSourceIndex === null ? "" : String(mapping.referenceSourceIndex)}
      />
      <input
        type="hidden"
        name="description_index"
        value={mapping.descriptionIndex === null ? "" : String(mapping.descriptionIndex)}
      />
      <input type="hidden" name="unit_index" value={mapping.unitIndex === null ? "" : String(mapping.unitIndex)} />
      <input
        type="hidden"
        name="quantity_index"
        value={mapping.quantityIndex === null ? "" : String(mapping.quantityIndex)}
      />
      <input
        type="hidden"
        name="unit_price_index"
        value={mapping.unitPriceIndex === null ? "" : String(mapping.unitPriceIndex)}
      />
      <input
        type="hidden"
        name="ignore_from_index"
        value={mapping.ignoreFromIndex === null ? "" : String(mapping.ignoreFromIndex)}
      />

      <div className="rounded-3xl border bg-slate-50 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="font-medium">Importador guiado</p>
            <p className="text-sm text-muted-foreground">
              Escolha a aba e mapeie as colunas antes de gravar os itens. Esse fluxo substitui a tentativa de adivinhacao.
            </p>
            {aiEnabled && aiTotalUsage ? (
              <p className="mt-1 text-xs text-muted-foreground">
                IA ativa • {aiTotalUsage.totalTokens} tokens nesta analise
              </p>
            ) : null}
          </div>
          {aiAvailable ? (
            <a
              href={aiEnabled ? "?ai=0" : "?ai=1"}
              className="inline-flex h-10 items-center rounded-xl border bg-white px-4 text-sm font-medium shadow-sm"
            >
              {aiEnabled ? "Desativar IA" : "Ativar IA"}
            </a>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="structured-document-id">1. Planilha</Label>
          <select
            id="structured-document-id"
            name="document_id"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={currentDocument?.documentId ?? ""}
            onChange={(event) => setSelectedDocumentId(event.target.value)}
          >
            {options.map((option) => (
              <option key={option.documentId} value={option.documentId}>
                {option.fileLabel}
              </option>
            ))}
          </select>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <input
              type="number"
              min={1}
              max={Math.max(currentSheet?.sampleRows.length ?? 1, 1)}
              value={headerRowIndex + 1}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next) || next < 1) return;
                setHeaderRowIndex(next - 1);
              }}
              className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex h-10 items-center rounded-xl bg-muted px-3 text-xs text-muted-foreground">
              Digite a linha manualmente
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="structured-sheet-name">2. Aba</Label>
          <select
            id="structured-sheet-name"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={selectedSheetName}
            onChange={(event) => setSelectedSheetName(event.target.value)}
          >
            {availableSheets.map((analysis) => (
              <option key={analysis.sheetName} value={analysis.sheetName}>
                {analysis.sheetName}
                {analysis.recommended ? " • recomendada" : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="header_row_index">3. Linha do cabecalho</Label>
          <select
            id="header_row_index"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={String(headerRowIndex)}
            onChange={(event) => setHeaderRowIndex(Number(event.target.value))}
          >
            {(currentSheet?.sampleRows ?? []).slice(0, 8).map((row, index) => (
              <option key={`${currentSheet?.sheetName || "sheet"}-${index}`} value={index}>
                Linha {index + 1} • {rowPreview(row)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {currentSheet ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={currentSheet.classification === "budget" ? "accent" : "secondary"}>
              {currentSheet.classification === "budget"
                ? "Aba com cara de orcamento"
                : currentSheet.classification === "budget_summary"
                  ? "Resumo detectado"
                  : currentSheet.classification === "memory"
                    ? "Memoria detectada"
                    : currentSheet.classification === "bdi"
                      ? "BDI detectado"
                      : "Outra aba"}
            </Badge>
            <Badge variant="outline">{currentSheet.interpreter === "ai" ? "IA" : "Heuristica"}</Badge>
            {currentSheet.recommended ? <Badge variant="accent">Recomendada</Badge> : null}
            <span className="text-sm text-muted-foreground">
              {currentSheet.columns.length} coluna(s) detectada(s)
              {currentSheet.confidence !== null ? ` • confianca ${(currentSheet.confidence * 100).toFixed(0)}%` : ""}
            </span>
          </div>

          <div className="rounded-2xl bg-muted/60 p-3 text-sm text-muted-foreground">
            A lista da linha de cabecalho mostra as primeiras 25 linhas da aba. Se o cabecalho real estiver mais abaixo, use o campo numerico para informar a linha exata.
          </div>

          <div className="rounded-3xl border bg-white p-4">
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="font-medium">4. Mapeamento das colunas</p>
                <p className="text-sm text-muted-foreground">
                  Associe as colunas da aba aos campos do sistema. Descricao e quantidade sao obrigatorias.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={skipGroupRows}
                  onChange={(event) => setSkipGroupRows(event.target.checked)}
                  className="h-4 w-4 rounded border"
                />
                Ignorar grupos e resumos
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {FIELD_LABELS.map((field) => (
                <ColumnSelect
                  key={field.key}
                  name={field.key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}
                  label={`${field.label}${field.required ? " *" : ""}`}
                  columns={currentSheet.columns}
                  value={mapping[field.key]}
                  onChange={(value) => setMapping((current) => ({ ...current, [field.key]: value }))}
                />
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="rounded-3xl border bg-white p-4">
              <p className="font-medium">5. Preview antes da importacao</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Este preview usa a aba e o mapeamento que voce acabou de escolher.
              </p>
              <div className="mt-4 space-y-2">
                {previewRows.length === 0 ? (
                  <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                    O preview ficou vazio. Ajuste a linha de cabecalho ou o mapeamento das colunas.
                  </div>
                ) : (
                  previewRows.map((row, index) => (
                    <div key={`${row.code}-${row.description}-${index}`} className="rounded-xl border p-3 text-sm">
                      <p className="font-medium">
                        {row.code ? `${row.code} • ` : ""}
                        {row.description}
                      </p>
                      <p className="text-muted-foreground">
                        {row.source ? `${row.source} • ` : ""}
                        {row.unit || "sem unidade"} • qtd. {row.quantity}
                        {row.unitPrice ? ` • R$ ${row.unitPrice.toFixed(2)}` : ""}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-4 rounded-3xl border bg-white p-4">
              <div>
                <p className="font-medium">Leitura da aba</p>
                <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                  {currentSheet.reasons.slice(0, 6).map((reason) => (
                    <li key={reason}>• {reason}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Quando usar este fluxo</p>
                <p className="mt-1">
                  Quando voce sabe qual aba quer importar e prefere controlar o mapeamento antes de gravar os itens.
                </p>
              </div>

              {aiEnabled && currentDocument?.aiUsage ? (
                <div className="rounded-xl border p-3 text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">Consumo desta planilha</p>
                  <p className="mt-1">
                    {currentDocument.aiUsage.totalTokens} tokens (entrada {currentDocument.aiUsage.inputTokens} / saida{" "}
                    {currentDocument.aiUsage.outputTokens})
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      <SubmitButton pendingLabel="Importando planilha...">Importar com mapeamento</SubmitButton>
    </form>
  );
}
