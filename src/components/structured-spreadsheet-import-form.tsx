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
  analyses: StructuredSpreadsheetSheetAnalysis[];
  suggestedSheetName: string | null;
}

export function StructuredSpreadsheetImportForm({
  workId,
  options,
}: {
  workId: string;
  options: StructuredSpreadsheetImportOption[];
}) {
  const [selectedDocumentId, setSelectedDocumentId] = useState(options[0]?.documentId ?? "");
  const currentDocument = useMemo(
    () => options.find((option) => option.documentId === selectedDocumentId) ?? options[0] ?? null,
    [options, selectedDocumentId],
  );
  const candidateSheets = currentDocument?.analyses.filter((analysis) => analysis.itemCount > 0) ?? [];
  const [selectedSheetName, setSelectedSheetName] = useState(
    currentDocument?.suggestedSheetName ?? candidateSheets[0]?.sheetName ?? "",
  );

  useEffect(() => {
    setSelectedSheetName(currentDocument?.suggestedSheetName ?? candidateSheets[0]?.sheetName ?? "");
  }, [currentDocument, candidateSheets]);

  const currentSheet =
    currentDocument?.analyses.find((analysis) => analysis.sheetName === selectedSheetName) ??
    currentDocument?.analyses[0] ??
    null;

  return (
    <form action={importStructuredSpreadsheetAction} className="grid gap-4 rounded-2xl border border-dashed p-4">
      <input type="hidden" name="work_id" value={workId} />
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
                {option.fileName}
              </option>
            ))}
          </select>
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
            {candidateSheets.map((analysis) => (
              <option key={analysis.sheetName} value={analysis.sheetName}>
                {analysis.sheetName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {currentSheet ? (
        <div className="space-y-4 rounded-2xl border bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={currentSheet.classification === "budget" ? "accent" : "secondary"}>
              {currentSheet.classification === "budget"
                ? "Aba principal sugerida"
                : currentSheet.classification === "budget_summary"
                  ? "Resumo detectado"
                  : currentSheet.classification}
            </Badge>
            <span className="text-sm text-muted-foreground">
              Score {currentSheet.score.toFixed(1)} • {currentSheet.itemCount} linha(s) candidata(s)
            </span>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-2">
              <p className="text-sm font-medium">Preview dos itens</p>
              <div className="space-y-2">
                {currentSheet.previewItems.length === 0 ? (
                  <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                    Nenhum item estruturado foi identificado nesta aba.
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
            </div>
          </div>
        </div>
      ) : null}

      <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
        O sistema agora classifica as abas, sugere a melhor para itens orcamentarios e deixa voce trocar antes de importar.
        Abas de resumo perdem prioridade por padrao.
      </div>

      <SubmitButton pendingLabel="Importando planilha...">Importar planilha estruturada</SubmitButton>
    </form>
  );
}
