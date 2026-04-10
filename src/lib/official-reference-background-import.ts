import { parseOfficialReferenceSpreadsheet } from "@/lib/official-reference-import";
import {
  parseOfficialReferencePackage,
  parseOfficialReferencePackageName,
} from "@/lib/official-reference-package";
import { createAdminClient } from "@/lib/supabase/admin";

function isZipDocument(fileName: string, mimeType?: string | null) {
  return fileName.toLowerCase().endsWith(".zip") || mimeType === "application/zip";
}

export async function processOfficialReferenceBaseImport(params: {
  baseId: string;
  ownerId: string;
  fileName: string;
  mimeType?: string | null;
  buffer: ArrayBuffer;
}) {
  const supabase = createAdminClient();

  await supabase
    .from("official_reference_bases")
    .update({
      processing_status: "processing",
      processing_message: "Lendo o arquivo e identificando composicoes oficiais.",
      processing_started_at: new Date().toISOString(),
    })
    .eq("id", params.baseId);

  try {
    let parsedCompositions: ReturnType<typeof parseOfficialReferenceSpreadsheet> = [];
    let packageImport: Awaited<ReturnType<typeof parseOfficialReferencePackage>> | null = null;

    if (isZipDocument(params.fileName, params.mimeType)) {
      packageImport = await parseOfficialReferencePackage(params.buffer, params.fileName);
      parsedCompositions = packageImport.compositions;
    } else {
      parsedCompositions = parseOfficialReferenceSpreadsheet(params.buffer);
    }

    const packageNameInfo = parseOfficialReferencePackageName(params.fileName);

    await supabase
      .from("official_reference_bases")
      .update({
        source_system: packageImport?.sourceSystem || packageNameInfo.sourceSystem || undefined,
        family_key: packageImport?.familyKey || packageNameInfo.familyKey || undefined,
        version_label: packageImport?.versionLabel || undefined,
        competence: packageImport?.competence || undefined,
        revision_label: packageImport?.revisionLabel || undefined,
        source_format:
          packageImport?.sourceFormat ||
          packageNameInfo.sourceFormat ||
          (isZipDocument(params.fileName, params.mimeType) ? "zip" : "spreadsheet"),
        package_file_name: packageImport?.packageFileName || params.fileName,
        package_metadata: packageImport?.packageMetadata || {},
      })
      .eq("id", params.baseId);

    await supabase
      .from("official_reference_compositions")
      .delete()
      .eq("base_id", params.baseId);

    if (parsedCompositions.length > 0) {
      const { error: insertError } = await supabase.from("official_reference_compositions").insert(
        parsedCompositions.map((composition) => ({
          base_id: params.baseId,
          owner_id: params.ownerId,
          code: composition.code,
          name: composition.name,
          unit: composition.unit,
          unit_price: composition.unit_price,
          source_sheet: composition.source_sheet,
          metadata: composition.metadata,
        })),
      );

      if (insertError) {
        throw new Error(insertError.message);
      }
    }

    await supabase
      .from("official_reference_bases")
      .update({
        processing_status: "completed",
        processing_message:
          parsedCompositions.length > 0
            ? `${parsedCompositions.length} composicao(oes) importada(s).`
            : "Pacote catalogado, mas nenhuma composicao estruturada foi encontrada.",
        processed_at: new Date().toISOString(),
        latest_synced_at: new Date().toISOString(),
      })
      .eq("id", params.baseId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha desconhecida ao processar a base oficial.";

    await supabase
      .from("official_reference_bases")
      .update({
        processing_status: "failed",
        processing_message: message,
        processed_at: new Date().toISOString(),
      })
      .eq("id", params.baseId);
  }
}

export function enqueueOfficialReferenceBaseImport(params: {
  baseId: string;
  ownerId: string;
  fileName: string;
  mimeType?: string | null;
  buffer: ArrayBuffer;
}) {
  setTimeout(() => {
    void processOfficialReferenceBaseImport(params);
  }, 0);
}
