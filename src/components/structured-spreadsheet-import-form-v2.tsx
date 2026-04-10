"use client";

import { useEffect, useMemo, useState } from "react";
import { importStructuredSpreadsheetAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type { StructuredSpreadsheetSheetAnalysis } from "@/lib/spreadsheet-structured-import";

interface StructuredSpreadsheetImportOption {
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

export function StructuredSpreadsheetImportFormV2({
  workId,
  options,
  aiEnabled,
  aiAvailable,
  aiTotalUsage,
}: {
  workId: string;
  options: StructuredSpreadsheetImportOption[];
  aiEnabled: boolean;
  aiAvailable: boolean;
  aiTotalUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  } | null;
}) {
  const [selectedDocumentId, setSelectedDocumentId] = useState(options[0]?.documentId ?? "");
  const currentDocument = useMemo(
    () => options.find((option) => option.documentId === selectedDocumentId) ?? options[0] ?? null,
    [options, selectedDocumentId],
  );
  const availableSheets = currentDocument?.analyses ?? [];
  const [selectedSheetName, setSelectedSheetName] = useState(
    currentDocument?.suggestedSheetName ?? availableSheets[0]?.sheetName ?? "",
  );

  useEffect(() => {
    setSelectedSheetName(currentDocument?.suggestedSheetName ?? availableSheets[0]?.sheetName ?? "");
  }, [currentDocument, availableSheets]);

  const currentSheet =
    currentDocument?.analyses.find((analysis) => analysis.sheetName === selectedSheetName) ??
    currentDocument?.analyses[0] ??
    null;
  const isSingleSheetDocument = (currentDocument?.analyses.length ?? 0) <= 1;
  const isCsvDocument = currentDocument?.fileKind === "csv";

  return (
    <form action={importStructuredSpreadsheetAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
      <input type="hidden" name="work_id" value={workId} />
      <input type="hidden" name="use_ai" value={aiEnabled ? "true" : "false"} />

      <div className="flex flex-col gap-3 rounded-2xl border bg-slate-50 p-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="font-medium">Interpretacao com IA</p>
          <p className="text-sm text-muted-foreground">
            {aiAvailable
              ? aiEnabled
                ? "Ativada para classificar abas e mapear colunas."
                : "Desativada. O sistema esta usando somente heuristica."
              : "OPENAI_API_KEY ausente. A interpretacao por IA nao esta disponivel neste ambiente."}
          </p>
          {aiEnabled && aiTotalUsage ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Tokens totais desta analise: {aiTotalUsage.totalTokens} (entrada {aiTotalUsage.inputTokens} / saida {aiTotalUsage.outputTokens})
            </p>
          ) : null}
        </div>
        {aiAvailable ? (
          <div className="flex gap-2">
            <a
              href={aiEnabled ? "?ai=0" : "?ai=1"}
              className="inline-flex h-10 items-center rounded-xl border bg-white px-4 text-sm font-medium shadow-sm"
            >
              {aiEnabled ? "Desativar IA" : "Ativar IA"}
            </a>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="structured-document-id">Planilha fonte</Label>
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
          {currentDocument ? (
            <p className="text-xs text-muted-foreground">
              Documento selecionado: {currentDocument.fileKind.toUpperCase()}
              {isSingleSheetDocument ? " • 1 aba lida" : ` • ${currentDocument.analyses.length} abas lidas`}
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="structured-sheet-name">Aba para itens orcamentarios</Label>
          <select
            id="structured-sheet-name"
            name="sheet_name"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={selectedSheetName}
            onChange={(event) => setSelectedSheetName(event.target.value)}
          >
            {availableSheets.map((analysis) => (
              <option key={analysis.sheetName} value={analysis.sheetName}>
                {analysis.sheetName}
                {analysis.recommended ? " • recomendada" : ""}
                {analysis.itemCount === 0 ? " • sem itens detectados" : ""}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            Todas as abas da planilha aparecem aqui. Se a sugestao nao fizer sentido, escolha manualmente a aba analitica.
          </p>
        </div>
      </div>

      {currentSheet ? (
        <div className="space-y-4 rounded-2xl border bg-white p-4">
          {isCsvDocument ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Este documento parece ser um CSV. CSV sempre tera apenas uma aba (`Sheet1`). Se a planilha original tinha
              varias abas, volte para o documento `.xlsx` ou `.xls`.
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={currentSheet.classification === "budget" ? "accent" : "secondary"}>
              {currentSheet.classification === "budget"
                ? "Aba principal sugerida"
                : currentSheet.classification === "budget_summary"
                  ? "Resumo detectado"
                  : currentSheet.classification === "memory"
                    ? "Memoria detectada"
                    : currentSheet.classification === "bdi"
                      ? "BDI detectado"
                  : currentSheet.classification}
            </Badge>
            <Badge variant="outline">{currentSheet.interpreter === "ai" ? "IA" : "Heuristica"}</Badge>
            {currentSheet.recommended ? <Badge variant="accent">Recomendada</Badge> : null}
            <span className="text-sm text-muted-foreground">
              Score {currentSheet.score.toFixed(1)} • {currentSheet.itemCount} linha(s) candidata(s)
              {currentSheet.confidence !== null ? ` • confianca ${(currentSheet.confidence * 100).toFixed(0)}%` : ""}
            </span>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-2">
              <p className="text-sm font-medium">Preview dos itens</p>
              <div className="space-y-2">
                {currentSheet.previewItems.length === 0 ? (
                  <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                    Nenhum item estruturado foi identificado nesta aba. Isso pode significar que a heuristica ainda nao
                    entendeu o layout, nao necessariamente que a aba esteja errada.
                  </div>
                ) : (
                  currentSheet.previewItems.map((item) => (
                    <div key={`${currentSheet.sheetName}-${item.code}-${item.description}`} className="rounded-xl border p-3 text-sm">
                      <p className="font-medium">
                        {item.code} {item.description}
                      </p>
                      <p className="text-muted-foreground">
                        {item.unit || "sem unidade"} • qtd. {item.quantity}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Leitura da aba</p>
              <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                <ul className="space-y-2">
                  {currentSheet.reasons.slice(0, 5).map((reason) => (
                    <li key={reason}>• {reason}</li>
                  ))}
                </ul>
              </div>
              {currentSheet.itemCount === 0 ? (
                <div className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
                  Se esta for a aba certa, tente com IA ativada ou siga pelo fluxo de extracao assistida para revisar as
                  linhas antes de importar.
                </div>
              ) : null}
            </div>
          </div>

          {currentSheet.columnMapping ? (
            <div className="rounded-xl border bg-slate-50 p-3 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Mapeamento detectado</p>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <span>Codigo item: {currentSheet.columnMapping.itemCodeIndex ?? "-"}</span>
                <span>Codigo referencia: {currentSheet.columnMapping.referenceCodeIndex ?? "-"}</span>
                <span>Fonte/banco: {currentSheet.columnMapping.referenceSourceIndex ?? "-"}</span>
                <span>Descricao: {currentSheet.columnMapping.descriptionIndex ?? "-"}</span>
                <span>Unidade: {currentSheet.columnMapping.unitIndex ?? "-"}</span>
                <span>Quantidade: {currentSheet.columnMapping.quantityIndex ?? "-"}</span>
              </div>
            </div>
          ) : null}

          {aiEnabled && currentDocument?.aiUsage ? (
            <div className="rounded-xl border bg-white p-3 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Consumo desta planilha</p>
              <p className="mt-2">
                {currentDocument.aiUsage.totalTokens} tokens totais (entrada {currentDocument.aiUsage.inputTokens} / saida {currentDocument.aiUsage.outputTokens})
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
        Use este fluxo quando a planilha tiver uma aba analitica com colunas como codigo, descricao, unidade e quantidade.
        O sistema compara as abas, sugere a melhor fonte e mostra um preview antes de gravar os itens.
      </div>

      <SubmitButton pendingLabel="Importando planilha...">Importar planilha analitica</SubmitButton>
    </form>
  );
}
