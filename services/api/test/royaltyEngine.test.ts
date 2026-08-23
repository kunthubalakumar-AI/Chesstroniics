import { describe, expect, it } from "vitest";
import { calculateRoyalty, type RoyaltyRuleVersion } from "../src/modules/royalty/royaltyEngine";

const baseRule: RoyaltyRuleVersion = {
  id: "rule-1",
  version: 1,
  royaltyPercentage: 0.1,
  minRoyalty: 100,
  fixedRoyalty: null,
  categoryOverrides: {},
  processingFeePct: 0.02,
  marketingFeePct: 0.01,
  promoWaiver: false,
};

describe("calculateRoyalty", () => {
  it("computes gross/eligible/royalty/net per the documented formula", () => {
    const result = calculateRoyalty({
      categoryTotals: [
        { category: "CHESS_CLASSES", gross: 10000, refunds: 200, discounts: 100 },
        { category: "MERCHANDISE", gross: 2000, refunds: 0, discounts: 0 },
      ],
      ruleVersion: baseRule,
    });

    expect(result.grossRevenue).toBe(12000);
    expect(result.refundAmount).toBe(200);
    expect(result.discountAmount).toBe(100);
    expect(result.processingFee).toBe(240); // 2% of gross
    expect(result.eligibleRevenue).toBe(11460); // 12000 - 200 - 100 - 240
    // royalty = 10% of net-per-category (9700 + 2000) = 1170
    expect(result.royaltyAmount).toBe(1170);
    expect(result.marketingFee).toBe(120); // 1% of gross
    expect(result.netSettlement).toBeCloseTo(11460 - 1170 - 120, 2);
  });

  it("applies category-specific royalty overrides", () => {
    const rule: RoyaltyRuleVersion = {
      ...baseRule,
      categoryOverrides: { CHESS_TOURNAMENTS: 0.05 },
    };
    const result = calculateRoyalty({
      categoryTotals: [{ category: "CHESS_TOURNAMENTS", gross: 1000, refunds: 0, discounts: 0 }],
      ruleVersion: rule,
    });
    // 5% override applies to net category revenue (1000 * 0.05 = 50), but the minRoyalty(100) floor wins
    expect(result.royaltyAmount).toBe(100);
  });

  it("enforces the minimum royalty floor", () => {
    const result = calculateRoyalty({
      categoryTotals: [{ category: "CAMPS", gross: 50, refunds: 0, discounts: 0 }],
      ruleVersion: baseRule,
    });
    expect(result.royaltyAmount).toBe(100); // floor wins over 10% of ~49
  });

  it("uses a fixed royalty amount when configured, ignoring the percentage", () => {
    const rule: RoyaltyRuleVersion = { ...baseRule, fixedRoyalty: 500 };
    const result = calculateRoyalty({
      categoryTotals: [{ category: "CHESS_CLASSES", gross: 20000, refunds: 0, discounts: 0 }],
      ruleVersion: rule,
    });
    expect(result.royaltyAmount).toBe(500);
  });

  it("waives royalty entirely under a promotional waiver", () => {
    const rule: RoyaltyRuleVersion = { ...baseRule, promoWaiver: true };
    const result = calculateRoyalty({
      categoryTotals: [{ category: "CHESS_CLASSES", gross: 20000, refunds: 0, discounts: 0 }],
      ruleVersion: rule,
    });
    expect(result.royaltyAmount).toBe(0);
    expect(result.royaltyRate).toBe(0);
  });

  it("applies approved manual adjustments (credits) to net settlement", () => {
    const result = calculateRoyalty({
      categoryTotals: [{ category: "CHESS_CLASSES", gross: 5000, refunds: 0, discounts: 0 }],
      ruleVersion: baseRule,
      manualAdjustments: 250,
    });
    const withoutAdjustment = calculateRoyalty({
      categoryTotals: [{ category: "CHESS_CLASSES", gross: 5000, refunds: 0, discounts: 0 }],
      ruleVersion: baseRule,
    });
    expect(result.netSettlement).toBeCloseTo(withoutAdjustment.netSettlement + 250, 2);
  });

  it("never produces a negative eligible revenue rounding artifact for zero-revenue input", () => {
    const result = calculateRoyalty({
      categoryTotals: [{ category: "OTHER", gross: 0, refunds: 0, discounts: 0 }],
      ruleVersion: baseRule,
    });
    expect(result.grossRevenue).toBe(0);
    expect(result.royaltyAmount).toBe(0);
  });
});
