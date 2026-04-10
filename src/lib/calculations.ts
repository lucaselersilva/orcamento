import type { BudgetItem, CompositionInput, CostComposition, Work } from "@/types/domain";

export interface CompositionWithInputs extends CostComposition {
  composition_inputs: CompositionInput[];
}

export interface ItemWithMetrics extends BudgetItem {
  budgeted_unit_price: number;
  budgeted_total: number;
  budget_vs_real_diff_pct: number | null;
  budget_vs_real_direction: "up" | "down" | "equal" | "none";
  resolved_base_unit_price: number;
  resolved_unit_price: number;
  subtotal: number;
  participation: number;
  cumulative: number;
  abc_class: "A" | "B" | "C";
}

type AbcClass = ItemWithMetrics["abc_class"];

export function calculateCompositionTotal(inputs: CompositionInput[]) {
  return inputs.reduce((total, input) => total + Number(input.quantity) * Number(input.unit_cost), 0);
}

export function calculateBdiPercentage(work: Pick<Work, "indirect_cost_pct" | "risk_pct" | "taxes_pct" | "profit_pct">) {
  return Number(work.indirect_cost_pct) + Number(work.risk_pct) + Number(work.taxes_pct) + Number(work.profit_pct);
}

export function calculateBdiFactor(work: Pick<Work, "indirect_cost_pct" | "risk_pct" | "taxes_pct" | "profit_pct">) {
  return 1 + calculateBdiPercentage(work) / 100;
}

export function hydrateBudgetItems(
  items: BudgetItem[],
  compositions: CompositionWithInputs[],
): ItemWithMetrics[] {
  const compositionTotals = new Map(compositions.map((composition) => [composition.id, calculateCompositionTotal(composition.composition_inputs)]));

  const enriched = items.map((item) => {
    const resolvedBaseUnitPrice =
      item.composition_id && compositionTotals.has(item.composition_id)
        ? Number(compositionTotals.get(item.composition_id))
        : Number(item.real_unit_price || item.unit_price);
    const resolvedUnitPrice = resolvedBaseUnitPrice * (1 + Number(item.item_bdi_pct || 0) / 100);
    const budgetBaseUnitPrice = Number(item.reference_unit_price || 0);
    const budgetedUnitPrice = budgetBaseUnitPrice * (1 + Number(item.item_bdi_pct || 0) / 100);
    const budgetedTotal = Number(item.quantity) * budgetedUnitPrice;
    const budgetVsRealDiffPct =
      Number(item.real_unit_price) > 0
        ? ((Number(item.reference_unit_price) - Number(item.real_unit_price)) / Number(item.real_unit_price)) * 100
        : null;
    const budgetVsRealDirection =
      budgetVsRealDiffPct === null
        ? ("none" as const)
        : budgetVsRealDiffPct > 0
          ? ("up" as const)
          : budgetVsRealDiffPct < 0
            ? ("down" as const)
            : ("equal" as const);

    return {
      ...item,
      budgeted_unit_price: budgetedUnitPrice,
      budgeted_total: budgetedTotal,
      budget_vs_real_diff_pct: budgetVsRealDiffPct,
      budget_vs_real_direction: budgetVsRealDirection,
      resolved_base_unit_price: resolvedBaseUnitPrice,
      resolved_unit_price: resolvedUnitPrice,
      subtotal: Number(item.quantity) * resolvedUnitPrice,
      participation: 0,
      cumulative: 0,
      abc_class: "C" as const,
    };
  });

  const grandTotal = enriched.reduce((total, item) => total + item.subtotal, 0);
  let cumulative = 0;

  const ranked = [...enriched].sort((a, b) => b.subtotal - a.subtotal);

  const classified = ranked.map((item) => {
    const participation = grandTotal === 0 ? 0 : (item.subtotal / grandTotal) * 100;
    cumulative += participation;
    const abcClass: AbcClass = cumulative <= 80 ? "A" : cumulative <= 95 ? "B" : "C";

    return {
      ...item,
      participation,
      cumulative,
      abc_class: abcClass,
    };
  });

  const byId = new Map(classified.map((item) => [item.id, item]));
  return items
    .map((item) => byId.get(item.id))
    .filter((item): item is ItemWithMetrics => Boolean(item));
}

export function summarizeWork(
  work: Pick<Work, "indirect_cost_pct" | "risk_pct" | "taxes_pct" | "profit_pct">,
  items: BudgetItem[],
  compositions: CompositionWithInputs[],
) {
  const hydratedItems = hydrateBudgetItems(items, compositions);
  const subtotal = hydratedItems.reduce((total, item) => total + item.subtotal, 0);
  const bdiPercentage = calculateBdiPercentage(work);
  const bdiAmount = subtotal * (bdiPercentage / 100);
  const total = subtotal + bdiAmount;

  return {
    hydratedItems,
    subtotal,
    bdiPercentage,
    bdiAmount,
    total,
  };
}
