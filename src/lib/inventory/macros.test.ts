import { describe, expect, it } from "vitest";
import { presetIngredients } from "@/data/presets";
import type { MealEntry } from "@/lib/schema/data";
import { cycleMacroStockStatus } from "./macros";

const now = "2026-11-10T00:00:00.000Z";
const ingredients = presetIngredients(now);
const egg = ingredients.find((i) => i.presetKey === "egg")!;

describe("cycleMacroStockStatus", () => {
  it("deducts planned meals from stock macro supply", () => {
    const entry: MealEntry = {
      id: "2026-11-10_breakfast",
      date: "2026-11-10",
      mealType: "breakfast",
      kind: "home",
      locked: false,
      eaten: false,
      scale: 1,
      items: [{ ingredientId: egg.id, grams: 200 }],
      dishes: [],
      updatedAt: now,
    };
    const view = cycleMacroStockStatus(
      [{ id: "lot1", ingredientId: egg.id, quantityG: 500, purchasedAt: "2026-11-01", expiresAt: "2027-01-01", storage: "fridge", status: "active", updatedAt: now }],
      [],
      ingredients,
      [entry],
      "2026-11-10",
      "2026-11-12",
    );
    expect(view.proteinPlannedG).toBeGreaterThan(0);
    expect(view.proteinSupplyG).toBeGreaterThan(view.proteinRemainingG);
    expect(view.proteinRemainingPct).toBeGreaterThan(0);
  });
});
