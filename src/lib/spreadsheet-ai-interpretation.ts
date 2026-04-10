export type SpreadsheetAISheetType = "budget" | "budget_summary" | "memory" | "bdi" | "other";

export interface SpreadsheetAIColumnMapping {
  itemCodeIndex: number | null;
  referenceCodeIndex: number | null;
  referenceSourceIndex: number | null;
  descriptionIndex: number | null;
  unitIndex: number | null;
  quantityIndex: number | null;
  ignoreFromIndex: number | null;
}

export interface SpreadsheetAISheetInterpretation {
  sheetName: string;
  sheetType: SpreadsheetAISheetType;
  confidence: number;
  reasons: string[];
  mapping: SpreadsheetAIColumnMapping | null;
}

export interface SpreadsheetAIWorkbookInterpretation {
  recommendedBudgetSheetName: string | null;
  sheets: SpreadsheetAISheetInterpretation[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  } | null;
}

interface SpreadsheetAISheetSnapshot {
  sheetName: string;
  rows: string[][];
}

function extractOutputText(response: unknown) {
  if (!response || typeof response !== "object") return null;

  const output = Reflect.get(response, "output");
  if (!Array.isArray(output)) return null;

  const parts = output.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const content = Reflect.get(item, "content");
    return Array.isArray(content) ? content : [];
  });

  const textItem = parts.find((part) => part && typeof part === "object" && Reflect.get(part, "type") === "output_text");
  const text = textItem && typeof textItem === "object" ? Reflect.get(textItem, "text") : null;

  return typeof text === "string" ? text : null;
}

export async function interpretSpreadsheetWithAI(
  snapshots: SpreadsheetAISheetSnapshot[],
): Promise<SpreadsheetAIWorkbookInterpretation | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || snapshots.length === 0) {
    return null;
  }

  const payload = {
    model: process.env.OPENAI_SPREADSHEET_MODEL || "gpt-5-mini",
    input: [
      {
        role: "system",
        content: [
          {
            type: "input_text",
            text:
              "Voce interpreta planilhas de orcamento de obras. Classifique cada aba, identifique se ela e orcamento principal, resumo, memoria, BDI ou outra. Quando houver linhas orcamentarias, aponte as colunas de codigo do item, codigo de referencia, fonte/banco (SINAPI, SICRO etc), descricao, unidade, quantidade, e a partir de qual coluna o resto deve ser ignorado por conter custos/percentuais. Responda estritamente no JSON solicitado.",
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify({
              sheets: snapshots,
              instructions: {
                prefer_budget_analytic_over_summary: true,
                ignore_cost_columns_for_budget_items: true,
              },
            }),
          },
        ],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "spreadsheet_interpretation",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["recommendedBudgetSheetName", "sheets"],
          properties: {
            recommendedBudgetSheetName: {
              anyOf: [{ type: "string" }, { type: "null" }],
            },
            sheets: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["sheetName", "sheetType", "confidence", "reasons", "mapping"],
                properties: {
                  sheetName: { type: "string" },
                  sheetType: {
                    type: "string",
                    enum: ["budget", "budget_summary", "memory", "bdi", "other"],
                  },
                  confidence: { type: "number" },
                  reasons: {
                    type: "array",
                    items: { type: "string" },
                  },
                  mapping: {
                    anyOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: [
                          "itemCodeIndex",
                          "referenceCodeIndex",
                          "referenceSourceIndex",
                          "descriptionIndex",
                          "unitIndex",
                          "quantityIndex",
                          "ignoreFromIndex",
                        ],
                        properties: {
                          itemCodeIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          referenceCodeIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          referenceSourceIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          descriptionIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          unitIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          quantityIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                          ignoreFromIndex: { anyOf: [{ type: "integer" }, { type: "null" }] },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    },
  };

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const json = await response.json();
    const outputText = extractOutputText(json);
    if (!outputText) return null;

    const parsed = JSON.parse(outputText) as Omit<SpreadsheetAIWorkbookInterpretation, "usage">;
    const usageObject = json && typeof json === "object" ? Reflect.get(json, "usage") : null;
    const inputTokens =
      usageObject && typeof usageObject === "object" && typeof Reflect.get(usageObject, "input_tokens") === "number"
        ? Number(Reflect.get(usageObject, "input_tokens"))
        : 0;
    const outputTokens =
      usageObject && typeof usageObject === "object" && typeof Reflect.get(usageObject, "output_tokens") === "number"
        ? Number(Reflect.get(usageObject, "output_tokens"))
        : 0;
    const totalTokens =
      usageObject && typeof usageObject === "object" && typeof Reflect.get(usageObject, "total_tokens") === "number"
        ? Number(Reflect.get(usageObject, "total_tokens"))
        : inputTokens + outputTokens;

    return {
      ...parsed,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens,
      },
    };
  } catch {
    return null;
  }
}
