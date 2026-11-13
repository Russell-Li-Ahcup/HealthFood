import { describe, expect, it } from "vitest";
import { entrySortKey, initIngredientStock, mealStockShortages, recipeFitsStock, shortagesForMeal } from "@/lib/inventory/availability";
import type { Ingredient, InventoryItem, MealEntry } from "@/lib/schema/data";

const ing = new Map<string, Ingredient>([
  ["oats", { id: "oats", name: "燕麦", category: "grain", storage: "room", shelfLifeDays: 365, purchaseUnit: "g", minPurchaseG: 500, pricePerUnit: 10, per100g: { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fiberG: 0 } }],
  ["milk", { id: "milk", name: "牛奶", category: "dairy", storage: "fridge", shelfLifeDays: 7, purchaseUnit: "瓶", unitWeightG: 1000, minPurchaseG: 1, pricePerUnit: 10, per100g: { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fiberG: 0 } }],
]);

describe("availability", () => {
  it("detects missing ingredients for a meal", () => {
    const inventory: InventoryItem[] = [
      { id: "lot1", ingredientId: "oats", quantityG: 50, purchasedAt: "2026-11-01", expiresAt: "2027-01-01", storage: "room", status: "active", updatedAt: "" },
    ];
    const entry: MealEntry = {
      id: "2026-11-09_breakfast",
      date: "2026-11-09",
      mealType: "breakfast",
      kind: "home",
      scale: 1,
      locked: false,
      eaten: false,
      items: [
        { ingredientId: "oats", grams: 80 },
        { ingredientId: "milk", grams: 200 },
      ],
      dishes: [],
      updatedAt: "",
    };
    const miss = shortagesForMeal(entry, inventory, [], [entry], ing);
    expect(miss.map((m) => m.name)).toEqual(expect.arrayContaining(["牛奶", "燕麦"]));
    expect(miss).toHaveLength(2);
  });

  it("orders meals within a day", () => {
    const a: MealEntry = { id: "a", date: "2026-11-09", mealType: "lunch", kind: "home", scale: 1, locked: false, eaten: false, items: [], dishes: [], updatedAt: "" };
    const b: MealEntry = { id: "b", date: "2026-11-09", mealType: "breakfast", kind: "home", scale: 1, locked: false, eaten: false, items: [], dishes: [], updatedAt: "" };
    expect(entrySortKey(b) < entrySortKey(a)).toBe(true);
  });

  it("recipeFitsStock respects remaining", () => {
    const stock = initIngredientStock(
      [{ id: "1", ingredientId: "oats", quantityG: 100, purchasedAt: "x", expiresAt: "2099-01-01", storage: "room", status: "active", updatedAt: "" }],
      [],
      "2026-11-09",
    );
    expect(recipeFitsStock([{ ingredientId: "oats", grams: 80 }], stock, ing)).toBe(true);
    expect(recipeFitsStock([{ ingredientId: "oats", grams: 120 }], stock, ing)).toBe(false);
    const left = new Map(stock);
    const miss = mealStockShortages(
      { id: "x", date: "d", mealType: "breakfast", kind: "home", scale: 1, locked: false, eaten: false, items: [{ ingredientId: "oats", grams: 120 }], dishes: [], updatedAt: "" },
      left,
      ing,
    );
    expect(miss[0]?.name).toBe("燕麦");
  });
});
