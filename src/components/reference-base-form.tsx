"use client";

import { useState, type ChangeEvent } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface ReferenceBaseDraft {
  sourceSystem: string;
  name: string;
  versionLabel: string;
  baseDate: string;
  helperText: string | null;
}

function buildDraftFromFileName(fileName: string): ReferenceBaseDraft | null {
  const normalized = fileName.trim();
  const zipMatch = normalized.match(/(SINAPI|SICRO|SEINFRA|TCPO)-(\d{4})-(\d{2})-formato-([a-z0-9]+)(?:_(Retificacao\d+))?\.zip$/i);

  if (zipMatch) {
    const [, sourceSystem, year, month, sourceFormat, revisionLabel] = zipMatch;
    const versionLabel = `${month}/${year}${revisionLabel ? ` ${revisionLabel}` : ""}`;

    return {
      sourceSystem: sourceSystem.toUpperCase(),
      name: `${sourceSystem.toUpperCase()} oficial ${versionLabel}`,
      versionLabel,
      baseDate: `${year}-${month}-01`,
      helperText: `Dados sugeridos a partir do ZIP oficial (${sourceFormat.toLowerCase()}${revisionLabel ? `, ${revisionLabel}` : ""}).`,
    };
  }

  const spreadsheetMatch = normalized.match(/(SINAPI|SICRO|SEINFRA|TCPO).*(\d{4})[-_](\d{2})/i);

  if (spreadsheetMatch) {
    const [, sourceSystem, year, month] = spreadsheetMatch;
    const versionLabel = `${month}/${year}`;

    return {
      sourceSystem: sourceSystem.toUpperCase(),
      name: `${sourceSystem.toUpperCase()} oficial ${versionLabel}`,
      versionLabel,
      baseDate: `${year}-${month}-01`,
      helperText: "Dados sugeridos a partir do nome do arquivo.",
    };
  }

  return null;
}

export function ReferenceBaseForm() {
  const [sourceSystem, setSourceSystem] = useState("");
  const [name, setName] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [baseDate, setBaseDate] = useState("");
  const [helperText, setHelperText] = useState<string | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) {
      setHelperText(null);
      return;
    }

    const draft = buildDraftFromFileName(selectedFile.name);
    if (!draft) {
      setHelperText("Nao foi possivel inferir automaticamente os dados do arquivo. Voce pode preencher manualmente.");
      return;
    }

    setSourceSystem((current) => current || draft.sourceSystem);
    setName((current) => current || draft.name);
    setVersionLabel((current) => current || draft.versionLabel);
    setBaseDate((current) => current || draft.baseDate);
    setHelperText(draft.helperText);
  }

  return (
    <form action="/api/reference-bases/import" method="post" encType="multipart/form-data" className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="source_system">Sistema</Label>
          <Input
            id="source_system"
            name="source_system"
            placeholder="SINAPI"
            required
            value={sourceSystem}
            onChange={(event) => setSourceSystem(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="name">Nome da base</Label>
          <Input
            id="name"
            name="name"
            placeholder="SINAPI Composicoes MG"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="version_label">Versao</Label>
          <Input
            id="version_label"
            name="version_label"
            placeholder="07/2025"
            value={versionLabel}
            onChange={(event) => setVersionLabel(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="base_date">Data-base</Label>
          <Input
            id="base_date"
            name="base_date"
            type="date"
            value={baseDate}
            onChange={(event) => setBaseDate(event.target.value)}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="file">Arquivo da base</Label>
        <Input
          id="file"
          name="file"
          type="file"
          accept=".xlsx,.xls,.csv,.zip,application/zip,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={handleFileChange}
        />
      </div>
      {helperText ? (
        <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
          {helperText}
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="notes">Observacoes</Label>
        <Textarea id="notes" name="notes" placeholder="UF, criterio de uso, origem da planilha, observacoes internas." />
      </div>
      <SubmitButton pendingLabel="Criando base...">Criar base oficial</SubmitButton>
    </form>
  );
}
