import type { RevenueCategoryCode } from "@chesstronics/shared";

export interface RoyaltyRuleVersion {
  id: string;
  version: number;
  royaltyPercentage: number; // e.g. 0.10 = 10%
  minRoyalty: number;
  fixedRoyalty: number | null;
  categoryOverrides: Partial<Record<RevenueCategoryCode, number>>;
  processingFeePct: number;
  marketingFeePct: number;
  promoWaiver: boolean;
}

export interface CategoryTotals {
  category: RevenueCategoryCode;
  gross: number;
  refunds: number;
  discounts: number;
}

export interface RoyaltyCalculationInput {
  categoryTotals: CategoryTotals[];
  ruleVersion: RoyaltyRuleVersion;
  manualAdjustments?: number; // credits (+) or extra deductions (-), approved only
}

export interface RoyaltyCalculationResult {
  grossRevenue: number;
  refundAmount: number;
  discountAmount: number;
  eligibleRevenue: number;
  royaltyRate: number;
  royaltyAmount: number;
  processingFee: number;
  marketingFee: number;
  adjustmentAmount: number;
  netSettlement: number;
  lineItems: Array<{ category: RevenueCategoryCode; gross: number; refunds: number; discounts: number; net: number }>;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Server-side-only royalty/settlement calculation. Never trust a client-supplied amount for any of
 * these fields (see docs/security-model.md, Critical Financial Controls #4). Pure function so it can
 * be unit tested exhaustively and reproduced against any historical royalty_rule_version.
 *
 *   Gross Revenue − Refunds − Discounts − Processing Adjustments = Eligible Revenue
 *   Eligible Revenue × Royalty Rate = Chesstronics Royalty
 *   Eligible Revenue − Royalty − Other Approved Fees + Credits = Net Franchise Settlement
 */
export function calculateRoyalty(input: RoyaltyCalculationInput): RoyaltyCalculationResult {
  const { categoryTotals, ruleVersion } = input;

  const lineItems = categoryTotals.map((c) => ({
    category: c.category,
    gross: round2(c.gross),
    refunds: round2(c.refunds),
    discounts: round2(c.discounts),
    net: round2(c.gross - c.refunds - c.discounts),
  }));

  const grossRevenue = round2(lineItems.reduce((sum, l) => sum + l.gross, 0));
  const refundAmount = round2(lineItems.reduce((sum, l) => sum + l.refunds, 0));
  const discountAmount = round2(lineItems.reduce((sum, l) => sum + l.discounts, 0));
  const processingFee = round2(grossRevenue * ruleVersion.processingFeePct);
  const marketingFee = round2(grossRevenue * ruleVersion.marketingFeePct);

  const eligibleRevenue = round2(grossRevenue - refundAmount - discountAmount - processingFee);

  let royaltyAmount: number;
  let royaltyRate: number;

  if (ruleVersion.promoWaiver) {
    royaltyAmount = 0;
    royaltyRate = 0;
  } else if (ruleVersion.fixedRoyalty != null) {
    royaltyAmount = round2(ruleVersion.fixedRoyalty);
    royaltyRate = eligibleRevenue > 0 ? round2(royaltyAmount / eligibleRevenue) : 0;
  } else {
    // Blend category-specific overrides with the base rate, weighted by each category's net revenue.
    let weightedRoyalty = 0;
    for (const l of lineItems) {
      const rate = ruleVersion.categoryOverrides[l.category] ?? ruleVersion.royaltyPercentage;
      weightedRoyalty += l.net * rate;
    }
    royaltyAmount = round2(Math.max(weightedRoyalty, eligibleRevenue > 0 ? ruleVersion.minRoyalty : 0));
    royaltyRate = eligibleRevenue > 0 ? round2(royaltyAmount / eligibleRevenue) : ruleVersion.royaltyPercentage;
  }

  const adjustmentAmount = round2(input.manualAdjustments ?? 0);
  const netSettlement = round2(eligibleRevenue - royaltyAmount - marketingFee + adjustmentAmount);

  return {
    grossRevenue,
    refundAmount,
    discountAmount,
    eligibleRevenue,
    royaltyRate,
    royaltyAmount,
    processingFee,
    marketingFee,
    adjustmentAmount,
    netSettlement,
    lineItems,
  };
}
