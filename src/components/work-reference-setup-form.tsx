import { updateWorkPrimaryReferenceAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import type { OfficialReferenceBase, WorkReferenceProfile } from "@/types/domain";

type FamilyOption = {
  familyKey: string;
  label: string;
};

interface WorkReferenceSetupFormProps {
  workId: string;
  availableBases: OfficialReferenceBase[];
  familyOptions: FamilyOption[];
  primaryProfile?: WorkReferenceProfile;
  auxiliaryProfiles: WorkReferenceProfile[];
  selectedFamilyKey: string;
  selectedBaseDate: string;
  selectedStateCode: string;
  selectedIsDesonerated: boolean;
  dateOptions: string[];
  stateOptions: string[];
}

export function WorkReferenceSetupForm({
  workId,
  availableBases,
  familyOptions,
  auxiliaryProfiles,
  selectedFamilyKey,
  selectedBaseDate,
  selectedStateCode,
  selectedIsDesonerated,
  dateOptions,
  stateOptions,
}: WorkReferenceSetupFormProps) {
  return (
    <form action={updateWorkPrimaryReferenceAction} className="grid gap-5">
      <input type="hidden" name="work_id" value={workId} />
      <div className="rounded-2xl border bg-muted/30 p-4 text-sm text-muted-foreground">
        O sistema procura a versao publicada ou ativa que combinar com a base principal, a data-base, a UF e a desoneracao escolhidas.
      </div>
      <div className="grid gap-4 md:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-2">
          <Label htmlFor="primary_family_key">Base de dados principal</Label>
          <select
            id="primary_family_key"
            name="primary_family_key"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            defaultValue={selectedFamilyKey}
          >
            {familyOptions.map((family) => (
              <option key={family.familyKey} value={family.familyKey}>
                {family.label}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium">
          <input
            type="checkbox"
            name="primary_is_desonerated"
            defaultChecked={selectedIsDesonerated}
            className="h-4 w-4 rounded border"
          />
          Com desoneracao
        </label>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="primary_base_date">Data base</Label>
          <select
            id="primary_base_date"
            name="primary_base_date"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            defaultValue={selectedBaseDate}
          >
            <option value="">Selecione</option>
            {dateOptions.map((baseDate) => (
              <option key={baseDate} value={baseDate}>
                {baseDate}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="primary_state_code">UF</Label>
          <select
            id="primary_state_code"
            name="primary_state_code"
            className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            defaultValue={selectedStateCode}
          >
            <option value="">Nao se aplica</option>
            {stateOptions.map((stateCode) => (
              <option key={stateCode} value={stateCode}>
                {stateCode}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-3">
        <div>
          <Label>Bases auxiliares</Label>
          <p className="mt-1 text-sm text-muted-foreground">
            Exemplo: combinar uma base principal do SINAPI com DNIT/SICRO ou outra referencia regional.
          </p>
        </div>
        <div className="max-h-56 space-y-2 overflow-y-auto rounded-2xl border p-3">
          {availableBases.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma base publicada ou personalizada disponivel ainda.</p>
          ) : (
            availableBases.map((base) => (
              <label key={base.id} className="flex items-start gap-3 rounded-2xl border p-3 text-sm">
                <input
                  type="checkbox"
                  name="auxiliary_base_ids"
                  value={base.id}
                  defaultChecked={auxiliaryProfiles.some((profile) => profile.base_id === base.id)}
                  className="mt-1 h-4 w-4 rounded border"
                />
                <span className="space-y-1">
                  <span className="block font-medium">
                    {base.source_system} - {base.name}
                  </span>
                  <span className="block text-muted-foreground">
                    {[base.base_date, base.state_code, base.is_desonerated ? "Com desoneracao" : "Sem desoneracao"]
                      .filter(Boolean)
                      .join(" • ")}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
      <SubmitButton pendingLabel="Salvando referencias...">Salvar referencias da obra</SubmitButton>
    </form>
  );
}
