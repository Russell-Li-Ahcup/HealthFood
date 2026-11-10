import { describe, expect, it } from "vitest";
import type { Ingredient } from "@/lib/schema/data";
import { purchaseShelfGuide, retailShelfHint } from "@/lib/shopping/shelf-guide";

const beef: Ingredient = {
  id: "beef",
  updatedAt: "",
  name: "瘦牛肉",
  category: "meat",
  per100g: { kcal: 100, proteinG: 20, fatG: 2, carbG: 0, fiberG: 0 },
  edibleRatio: 1,
  purchaseUnit: "g",
  unitWeightG: 1,
  minPurchaseG: 0,
  storage: "fridge",
  shelfLifeDays: 2,
  freezable: true,
  frozenShelfLifeDays: 120,
};

describe("shelf-guide", () => {
  it("suggests beef retail 5-7 days", () => {
    expect(retailShelfHint(beef).min).toBe(5);
    expect(retailShelfHint(beef).max).toBe(7);
  });

  it("computes min expiry from last use", () => {
    const guide = purchaseShelfGuide({
      purchaseDate: "2026-11-09",
      lastUseDate: "2026-11-14",
      ingredient: beef,
    });
    expect(guide?.minExpiryDate).toBe("2026-11-14");
    expect(guide?.minDaysOnLabel).toBe(5);
    expect(guide?.shopLine).toContain("11月14日");
  });
});
