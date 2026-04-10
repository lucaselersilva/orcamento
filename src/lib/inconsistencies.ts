import type { BidDocument, Work } from "@/types/domain";
import { calculateBdiPercentage, calculateCompositionTotal, type CompositionWithInputs, type ItemWithMetrics } from "@/lib/calculations";

export interface Inconsistency {
  id: string;
  severity: "high" | "medium" | "low";
  title: string;
  description: string;
}

function makeIssue(id: string, severity: Inconsistency["severity"], title: string, description: string): Inconsistency {
  return { id, severity, title, description };
}

export function detectWorkInconsistencies(
  work: Pick<Work, "name" | "indirect_cost_pct" | "risk_pct" | "taxes_pct" | "profit_pct" | "primary_reference_base_id">,
  items: ItemWithMetrics[],
  compositions: CompositionWithInputs[],
  documents: BidDocument[],
) {
  const issues: Inconsistency[] = [];

  if (documents.length === 0) {
    issues.push(
      makeIssue(
        "missing-bid-document",
        "medium",
        "Edital nao enviado",
        "A obra ainda nao possui PDF do edital vinculado para consulta centralizada.",
      ),
    );
  }

  if (calculateBdiPercentage(work) === 0) {
    issues.push(
      makeIssue(
        "missing-bdi",
        "medium",
        "BDI zerado",
        "Os percentuais de custos indiretos, risco, tributos e lucro ainda nao foram configurados.",
      ),
    );
  }

  if (!work.primary_reference_base_id) {
    issues.push(
      makeIssue(
        "missing-primary-reference-base",
        "low",
        "Sem base principal",
        "A obra ainda nao possui uma base oficial principal definida para comparacoes tecnicas e importacoes.",
      ),
    );
  }

  if (items.length === 0) {
    issues.push(
      makeIssue(
        "missing-budget-items",
        "high",
        "Sem itens orcamentarios",
        "A obra ainda nao possui itens para formar subtotal, curva ABC e preco final.",
      ),
    );
  }

  items.forEach((item) => {
    if (Number(item.quantity) <= 0) {
      issues.push(
        makeIssue(
          `item-quantity-${item.id}`,
          "high",
          "Item com quantidade zerada",
          `${item.description} esta com quantidade igual ou menor que zero.`,
        ),
      );
    }

    if (Number(item.resolved_unit_price) <= 0) {
      issues.push(
        makeIssue(
          `item-price-${item.id}`,
          "high",
          "Item com preco zerado",
          `${item.description} esta com preco unitario resolvido igual ou menor que zero.`,
        ),
      );
    }

    if (!item.unit?.trim()) {
      issues.push(
        makeIssue(
          `item-unit-${item.id}`,
          "medium",
          "Item sem unidade",
          `${item.description} nao possui unidade informada.`,
        ),
      );
    }
  });

  compositions.forEach((composition) => {
    if (composition.composition_inputs.length === 0) {
      issues.push(
        makeIssue(
          `composition-empty-${composition.id}`,
          "medium",
          "Composicao sem insumos",
          `${composition.name} ainda nao possui insumos cadastrados.`,
        ),
      );
      return;
    }

    if (calculateCompositionTotal(composition.composition_inputs) <= 0) {
      issues.push(
        makeIssue(
          `composition-total-${composition.id}`,
          "high",
          "Composicao com custo zerado",
          `${composition.name} possui insumos, mas o custo total resultante esta zerado.`,
        ),
      );
    }
  });

  return issues;
}

export function getSeverityCount(issues: Inconsistency[], severity: Inconsistency["severity"]) {
  return issues.filter((issue) => issue.severity === severity).length;
}
