import { describe, expect, it } from "vitest";
import type { Ingredient, Product, RecipeItem } from "@/lib/schema/data";
import { itemsNutrients, servingToPer100g } from "./recipe";

const ing: Ingredient = {
  id: "i1",
  updatedAt: "",
  name: "鸡胸",
  category: "meat",
  per100g: { kcal: 100, proteinG: 20, fatG: 2, carbG: 0, fiberG: 0 },
  edibleRatio: 1,
  purchaseUnit: "g",
  unitWeightG: 1,
  minPurchaseG: 0,
  storage: "fridge",
  shelfLifeDays: 3,
  freezable: true,
};

const product: Product = {
  id: "p1",
  name: "调味鸡胸",
  updatedAt: "",
  ingredientId: "i1",
  per100g: { kcal: 180, proteinG: 18, fatG: 8, carbG: 3, fiberG: 0 },
  repeat: true,
  boughtCount: 0,
};

describe("package nutrition", () => {
  it("converts per serving to per 100g", () => {
    const per100 = servingToPer100g({ kcal: 50, proteinG: 5, fatG: 2, carbG: 6, fiberG: 1 }, 50);
    expect(per100.kcal).toBe(100);
    expect(per100.proteinG).toBe(10);
  });

  it("prefers product label over ingredient", () => {
    const items: RecipeItem[] = [{ ingredientId: "i1", productId: "p1", grams: 100 }];
    const fromIng = itemsNutrients(items, new Map([["i1", ing]])).kcal;
    const fromPack = itemsNutrients(items, new Map([["i1", ing]]), new Map([["p1", product]])).kcal;
    expect(fromIng).toBe(100);
    expect(fromPack).toBe(180);
  });
});
