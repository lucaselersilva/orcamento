import { parseOfficialReferenceSpreadsheet } from "@/lib/official-reference-import";
import {
  parseOfficialReferencePackage,
} from "@/lib/official-reference-package";
import { createAdminClient } from "@/lib/supabase/admin";

interface ConfiguredOfficialSource {
  familyKey: string;
  sourceSystem: string;
  name: string;
  downloadUrl: string;
  versionLabel?: string | null;
  baseDate?: string | null;
  competence?: string | null;
  revisionLabel?: string | null;
  sourceFormat?: string | null;
  packageFileName?: string | null;
}

function isZipUrl(url: string) {
  return url.toLowerCase().endsWith(".zip");
}

function formatCompetenceFromDate(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function buildVersionLabelFromCompetence(competence: string, revisionLabel?: string | null) {
  const [year, month] = competence.split("-");
  return `${month}/${year}${revisionLabel ? ` ${revisionLabel}` : ""}`;
}

function parseRevisionOrder(revisionLabel?: string | null) {
  if (!revisionLabel) return 0;
  const match = revisionLabel.match(/Retificacao(\d+)/i);
  return match ? Number(match[1]) : 0;
}

function compareCandidatePriority(left: ConfiguredOfficialSource, right: ConfiguredOfficialSource) {
  const leftFormatScore = left.sourceFormat === "xlsx" ? 3 : left.sourceFormat === "xls" ? 2 : left.sourceFormat === "pdf" ? 1 : 0;
  const rightFormatScore = right.sourceFormat === "xlsx" ? 3 : right.sourceFormat === "xls" ? 2 : right.sourceFormat === "pdf" ? 1 : 0;

  if (leftFormatScore !== rightFormatScore) {
    return rightFormatScore - leftFormatScore;
  }

  return parseRevisionOrder(right.revisionLabel) - parseRevisionOrder(left.revisionLabel);
}

async function urlExists(url: string) {
  try {
    const headResponse = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (headResponse.ok) {
      return true;
    }

    if (![403, 405].includes(headResponse.status)) {
      return false;
    }

    const getResponse = await fetch(url, { method: "GET", cache: "no-store" });
    return getResponse.ok;
  } catch {
    return false;
  }
}

function getDirectConfiguredSources(): ConfiguredOfficialSource[] {
  return [
    {
      familyKey: "sinapi",
      sourceSystem: "SINAPI",
      name: "SINAPI oficial",
      downloadUrl: process.env.SINAPI_REFERENCE_URL || "",
      versionLabel: process.env.SINAPI_REFERENCE_VERSION || null,
      baseDate: process.env.SINAPI_REFERENCE_BASE_DATE || null,
    },
    {
      familyKey: "sicro",
      sourceSystem: "SICRO",
      name: "SICRO oficial",
      downloadUrl: process.env.SICRO_REFERENCE_URL || "",
      versionLabel: process.env.SICRO_REFERENCE_VERSION || null,
      baseDate: process.env.SICRO_REFERENCE_BASE_DATE || null,
    },
  ].filter((source) => Boolean(source.downloadUrl));
}

async function discoverSinapiSources() {
  const candidates: ConfiguredOfficialSource[] = [];
  const checkedCompetences: string[] = [];
  const now = new Date();

  for (let offset = 0; offset < 4; offset += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const competence = formatCompetenceFromDate(date);
    checkedCompetences.push(competence);
  }

  for (const competence of checkedCompetences) {
    const [year, month] = competence.split("-");
    const rawCandidates: ConfiguredOfficialSource[] = [];

    for (const format of ["xlsx", "pdf"] as const) {
      rawCandidates.push({
        familyKey: "sinapi",
        sourceSystem: "SINAPI",
        name: "SINAPI oficial",
        downloadUrl: `https://www.caixa.gov.br/Downloads/sinapi-relatorios-mensais/SINAPI-${year}-${month}-formato-${format}.zip`,
        competence,
        sourceFormat: format,
        versionLabel: buildVersionLabelFromCompetence(competence),
        baseDate: `${year}-${month}-01`,
        packageFileName: `SINAPI-${year}-${month}-formato-${format}.zip`,
      });

      for (let revision = 1; revision <= 3; revision += 1) {
        const revisionLabel = `Retificacao${String(revision).padStart(2, "0")}`;
        rawCandidates.push({
          familyKey: "sinapi",
          sourceSystem: "SINAPI",
          name: "SINAPI oficial",
          downloadUrl: `https://www.caixa.gov.br/Downloads/sinapi-relatorios-mensais/SINAPI-${year}-${month}-formato-${format}_${revisionLabel}.zip`,
          competence,
          revisionLabel,
          sourceFormat: format,
          versionLabel: buildVersionLabelFromCompetence(competence, revisionLabel),
          baseDate: `${year}-${month}-01`,
          packageFileName: `SINAPI-${year}-${month}-formato-${format}_${revisionLabel}.zip`,
        });
      }
    }

    const existing = await Promise.all(
      rawCandidates.map(async (candidate) => ((await urlExists(candidate.downloadUrl)) ? candidate : null)),
    );

    const available = existing.filter((candidate): candidate is ConfiguredOfficialSource => Boolean(candidate));
    available.sort(compareCandidatePriority);
    candidates.push(...available);
  }

  return candidates;
}

async function getConfiguredSources() {
  const directSources = getDirectConfiguredSources();
  const hasDirectSinapi = directSources.some((source) => source.familyKey === "sinapi");
  const discoveredSinapi = hasDirectSinapi ? [] : await discoverSinapiSources();
  const merged = [...directSources, ...discoveredSinapi];
  const deduplicated = new Map<string, ConfiguredOfficialSource>();

  for (const source of merged) {
    const key = `${source.familyKey}::${source.downloadUrl}`;
    if (!deduplicated.has(key)) {
      deduplicated.set(key, source);
    }
  }

  return Array.from(deduplicated.values());
}

async function deactivateSiblingBases(
  supabase: ReturnType<typeof createAdminClient>,
  source: ConfiguredOfficialSource,
  currentBaseId: string,
) {
  let query = supabase
    .from("official_reference_bases")
    .update({ is_active: false })
    .eq("scope", "system")
    .eq("family_key", source.familyKey)
    .neq("id", currentBaseId);

  if (source.competence) {
    query = query.eq("competence", source.competence);
  }

  await query;
}

async function upsertBaseAndCompositions(
  supabase: ReturnType<typeof createAdminClient>,
  source: ConfiguredOfficialSource,
  compositions: ReturnType<typeof parseOfficialReferenceSpreadsheet>,
  packageMetadata: Record<string, unknown>,
) {
  const versionLabel =
    source.versionLabel ||
    (source.competence ? buildVersionLabelFromCompetence(source.competence, source.revisionLabel) : new Date().toISOString().slice(0, 7));
  const baseDate = source.baseDate || (source.competence ? `${source.competence}-01` : null);

  const { data: existingBase } = await supabase
    .from("official_reference_bases")
    .select("id")
    .eq("scope", "system")
    .eq("family_key", source.familyKey)
    .eq("version_label", versionLabel)
    .maybeSingle();

  let baseId = existingBase?.id ?? null;

  const basePayload = {
    owner_id: null,
    scope: "system" as const,
    family_key: source.familyKey,
    source_system: source.sourceSystem,
    name: source.name,
    version_label: versionLabel,
    competence: source.competence || null,
    revision_label: source.revisionLabel || null,
    source_format: source.sourceFormat || (isZipUrl(source.downloadUrl) ? "zip" : "spreadsheet"),
    source_url: source.downloadUrl,
    package_file_name: source.packageFileName || source.downloadUrl.split("/").pop() || null,
    package_metadata: packageMetadata,
    base_date: baseDate,
    is_published: true,
    is_active: true,
    published_at: new Date().toISOString(),
    latest_synced_at: new Date().toISOString(),
  };

  if (!baseId) {
    const { data: insertedBase, error: baseError } = await supabase
      .from("official_reference_bases")
      .insert(basePayload)
      .select("id")
      .single();

    if (baseError || !insertedBase) {
      throw new Error(baseError?.message ?? `Nao foi possivel criar a base ${source.sourceSystem}.`);
    }

    baseId = insertedBase.id;
  } else {
    const { error: updateBaseError } = await supabase
      .from("official_reference_bases")
      .update(basePayload)
      .eq("id", baseId);

    if (updateBaseError) {
      throw new Error(updateBaseError.message);
    }
  }

  await deactivateSiblingBases(supabase, source, baseId);

  const { error: deleteError } = await supabase
    .from("official_reference_compositions")
    .delete()
    .eq("base_id", baseId);

  if (deleteError) {
    throw new Error(deleteError.message);
  }

  if (compositions.length > 0) {
    const { error: insertCompositionsError } = await supabase.from("official_reference_compositions").insert(
      compositions.map((composition) => ({
        base_id: baseId,
        owner_id: null,
        code: composition.code,
        name: composition.name,
        unit: composition.unit,
        unit_price: composition.unit_price,
        source_sheet: composition.source_sheet,
        metadata: composition.metadata,
      })),
    );

    if (insertCompositionsError) {
      throw new Error(insertCompositionsError.message);
    }
  }

  return {
    baseId,
    versionLabel,
    baseDate,
  };
}

export async function syncConfiguredOfficialReferences() {
  const supabase = createAdminClient();
  const sources = await getConfiguredSources();
  const results: { familyKey: string; status: "success" | "failed"; summary: string }[] = [];

  for (const source of sources) {
    try {
      const response = await fetch(source.downloadUrl, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Falha ao baixar ${source.sourceSystem}: HTTP ${response.status}.`);
      }

      const arrayBuffer = await response.arrayBuffer();
      let compositions: ReturnType<typeof parseOfficialReferenceSpreadsheet> = [];
      let packageMetadata: Record<string, unknown> = {};
      let enrichedSource = source;

      if (isZipUrl(source.downloadUrl)) {
        const packageFileName = source.packageFileName || source.downloadUrl.split("/").pop() || "pacote-oficial.zip";
        const parsedPackage = await parseOfficialReferencePackage(arrayBuffer, packageFileName);
        compositions = parsedPackage.compositions;
        packageMetadata = parsedPackage.packageMetadata;
        enrichedSource = {
          ...source,
          sourceSystem: parsedPackage.sourceSystem || source.sourceSystem,
          familyKey: parsedPackage.familyKey || source.familyKey,
          competence: parsedPackage.competence || source.competence || null,
          revisionLabel: parsedPackage.revisionLabel || source.revisionLabel || null,
          sourceFormat: parsedPackage.sourceFormat || source.sourceFormat || "zip",
          versionLabel: parsedPackage.versionLabel || source.versionLabel || null,
          packageFileName: parsedPackage.packageFileName,
        };
      } else {
        compositions = parseOfficialReferenceSpreadsheet(arrayBuffer);
      }

      const { baseId, versionLabel, baseDate } = await upsertBaseAndCompositions(
        supabase,
        enrichedSource,
        compositions,
        packageMetadata,
      );

      const summary =
        compositions.length > 0
          ? `${compositions.length} composicao(oes) sincronizada(s).`
          : "Pacote oficial catalogado sem planilha estruturada para composicoes.";

      await supabase.from("official_reference_sync_runs").insert({
        source_system: enrichedSource.sourceSystem,
        family_key: enrichedSource.familyKey,
        version_label: versionLabel,
        base_date: baseDate,
        status: "success",
        summary,
        base_id: baseId,
      });

      results.push({
        familyKey: enrichedSource.familyKey,
        status: "success",
        summary: `${enrichedSource.sourceSystem}: ${summary}`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro desconhecido na sincronizacao.";

      await supabase.from("official_reference_sync_runs").insert({
        source_system: source.sourceSystem,
        family_key: source.familyKey,
        version_label: source.versionLabel ?? null,
        base_date: source.baseDate ?? null,
        status: "failed",
        summary: message,
        base_id: null,
      });

      results.push({
        familyKey: source.familyKey,
        status: "failed",
        summary: `${source.sourceSystem}: ${message}`,
      });
    }
  }

  return results;
}
