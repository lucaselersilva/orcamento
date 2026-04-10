import { NextResponse } from "next/server";
import { z } from "zod";
import { enqueueOfficialReferenceBaseImport } from "@/lib/official-reference-background-import";
import { parseOfficialReferencePackageName } from "@/lib/official-reference-package";
import { createClient } from "@/lib/supabase/server";

const officialReferenceBaseSchema = z.object({
  name: z.string().min(3, "Informe o nome da base oficial."),
  source_system: z.string().min(2, "Informe a sigla ou nome da base."),
  version_label: z.string().optional(),
  base_date: z.string().optional(),
  notes: z.string().optional(),
});

function withQuery(path: string, key: "error" | "success", message: string) {
  return `${path}?${key}=${encodeURIComponent(message)}`;
}

function normalizeFamilyKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "custom";
}

function isSpreadsheetDocument(fileName: string, mimeType?: string | null) {
  const normalizedName = fileName.toLowerCase();

  return (
    normalizedName.endsWith(".xlsx") ||
    normalizedName.endsWith(".xls") ||
    normalizedName.endsWith(".csv") ||
    mimeType === "application/vnd.ms-excel" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType === "text/csv" ||
    mimeType === "application/csv"
  );
}

function isZipDocument(fileName: string, mimeType?: string | null) {
  return fileName.toLowerCase().endsWith(".zip") || mimeType === "application/zip";
}

function getDatabaseErrorMessage(message: string) {
  if (message.includes("schema cache") || message.includes("Could not find the table")) {
    return "O banco ainda nao foi inicializado com as migrations do projeto. Aplique as migrations no Supabase.";
  }

  return message;
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const formData = await request.formData();
  const parsed = officialReferenceBaseSchema.safeParse({
    name: formData.get("name"),
    source_system: formData.get("source_system"),
    version_label: formData.get("version_label"),
    base_date: formData.get("base_date"),
    notes: formData.get("notes"),
  });

  if (!parsed.success) {
    return NextResponse.redirect(
      new URL(withQuery("/references", "error", parsed.error.issues[0]?.message ?? "Base oficial invalida."), url),
    );
  }

  const file = formData.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;

  if (upload && !isSpreadsheetDocument(upload.name, upload.type) && !isZipDocument(upload.name, upload.type)) {
    return NextResponse.redirect(
      new URL(withQuery("/references", "error", "Envie uma planilha XLSX/XLS/CSV ou um pacote ZIP oficial para importar a base."), url),
    );
  }

  const inferredPackage = upload && isZipDocument(upload.name, upload.type)
    ? parseOfficialReferencePackageName(upload.name)
    : null;
  let uploadBuffer: ArrayBuffer | null = null;

  if (upload) {
    uploadBuffer = await upload.arrayBuffer();
  }

  const duplicateFilters = {
    owner_id: user.id,
    scope: "custom",
    family_key: inferredPackage?.familyKey || normalizeFamilyKey(parsed.data.source_system),
    version_label: inferredPackage?.versionLabel || parsed.data.version_label || null,
    package_file_name: upload?.name || null,
  };

  let duplicateQuery = supabase
    .from("official_reference_bases")
    .select("id, name")
    .eq("owner_id", duplicateFilters.owner_id)
    .eq("scope", duplicateFilters.scope)
    .eq("family_key", duplicateFilters.family_key);

  if (duplicateFilters.version_label) {
    duplicateQuery = duplicateQuery.eq("version_label", duplicateFilters.version_label);
  } else {
    duplicateQuery = duplicateQuery.is("version_label", null);
  }

  if (duplicateFilters.package_file_name) {
    duplicateQuery = duplicateQuery.eq("package_file_name", duplicateFilters.package_file_name);
  }

  const { data: duplicateBase } = await duplicateQuery.maybeSingle();

  if (duplicateBase) {
    return NextResponse.redirect(
      new URL(
        withQuery(
          "/references",
          "error",
          `A base ${duplicateBase.name} ja foi importada anteriormente. Exclua a base antiga ou use outra versao/arquivo.`,
        ),
        url,
      ),
    );
  }

  const { data: base, error: baseError } = await supabase
    .from("official_reference_bases")
    .insert({
      owner_id: user.id,
      scope: "custom",
      family_key: inferredPackage?.familyKey || normalizeFamilyKey(parsed.data.source_system),
      name: parsed.data.name,
      source_system: inferredPackage?.sourceSystem || parsed.data.source_system,
      version_label: inferredPackage?.versionLabel || parsed.data.version_label || null,
      competence: inferredPackage?.competence || null,
      revision_label: inferredPackage?.revisionLabel || null,
      source_format: inferredPackage?.sourceFormat || (upload ? (isZipDocument(upload.name, upload.type) ? "zip" : "spreadsheet") : null),
      source_url: null,
      package_file_name: upload?.name || null,
      package_metadata: {},
      base_date: parsed.data.base_date || null,
      notes: parsed.data.notes || null,
      is_published: false,
      is_active: false,
      processing_status: upload ? "queued" : "completed",
      processing_message: upload ? "Base recebida. Aguardando processamento em segundo plano." : null,
      processing_started_at: null,
      processed_at: upload ? null : new Date().toISOString(),
    })
    .select("id")
    .single();

  if (baseError || !base) {
    return NextResponse.redirect(
      new URL(
        withQuery("/references", "error", getDatabaseErrorMessage(baseError?.message ?? "Nao foi possivel criar a base oficial.")),
        url,
      ),
    );
  }

  if (upload && uploadBuffer) {
    enqueueOfficialReferenceBaseImport({
      baseId: base.id,
      ownerId: user.id,
      fileName: upload.name,
      mimeType: upload.type,
      buffer: uploadBuffer,
    });
  }

  const successMessage =
    upload
      ? "Base oficial criada e colocada em processamento. A pagina sera atualizada com o resultado."
      : "Base oficial criada.";

  return NextResponse.redirect(new URL(withQuery("/references", "success", successMessage), url));
}
