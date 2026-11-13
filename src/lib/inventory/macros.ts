import { itemsNutrients } from "@/lib/nutrition/recipe";
import type { Ingredient, MealEntry, Product } from "@/lib/schema/data";
import { applyMealToStock, entrySortKey, initIngredientStock, shortagesForMeal } from "./availability";

export function macrosInStockMap(stock: Map<string, number>, ing: Map<string, Ingredient>): { proteinG: number; carbG: number } {
  let proteinG = 0;
  let carbG = 0;
  for (const [ingredientId, grossG] of stock) {
    if (grossG <= 0) continue;
    const i = ing.get(ingredientId);
    if (!i) continue;
    const edible = grossG * (i.edibleRatio || 1);
    const ratio = edible / 100;
    proteinG += i.per100g.proteinG * ratio;
    carbG += i.per100g.carbG * ratio;
  }
  return { proteinG, carbG };
}

export interface CycleMacroStockView {
  proteinSupplyG: number;
  carbSupplyG: number;
  proteinPlannedG: number;
  carbPlannedG: number;
  proteinRemainingG: number;
  carbRemainingG: number;
  proteinRemainingPct: number;
  carbRemainingPct: number;
  shortageMeals: number;
}

/** 从采购段起点模拟扣库存：看扣完本段计划后还能提供多少蛋白/碳水。 */
export function cycleMacroStockStatus(
  inventory: Parameters<typeof initIngredientStock>[0],
  products: Product[],
  ingredients: Ingredient[],
  mealEntries: MealEntry[],
  cycleStart: string,
  cycleEnd: string,
): CycleMacroStockView {
  const ing = new Map(ingredients.map((i) => [i.id, i]));
  const pmap = new Map(products.map((p) => [p.id, p]));
  const stock = initIngredientStock(inventory, products, cycleStart);
  const supply = macrosInStockMap(stock, ing);

  const meals = mealEntries
    .filter((e) => e.date >= cycleStart && e.date <= cycleEnd && e.kind === "home" && e.items.length > 0)
    .sort((a, b) => entrySortKey(a).localeCompare(entrySortKey(b)));

  let proteinPlanned = 0;
  let carbPlanned = 0;
  let shortageMeals = 0;
  for (const e of meals) {
    if (!e.eaten) {
      const n = itemsNutrients(e.items, ing, pmap);
      proteinPlanned += n.proteinG;
      carbPlanned += n.carbG;
      if (shortagesForMeal(e, inventory, products, mealEntries, ing).length > 0) shortageMeals += 1;
    }
    applyMealToStock(stock, e, ing);
  }

  for (const [k, v] of stock) {
    if (v < 0) stock.set(k, 0);
  }
  const remaining = macrosInStockMap(stock, ing);

  const proteinRemainingPct = proteinPlanned > 0 ? (remaining.proteinG / proteinPlanned) * 100 : remaining.proteinG > 0 ? 100 : 0;
  const carbRemainingPct = carbPlanned > 0 ? (remaining.carbG / carbPlanned) * 100 : remaining.carbG > 0 ? 100 : 0;

  return {
    proteinSupplyG: supply.proteinG,
    carbSupplyG: supply.carbG,
    proteinPlannedG: proteinPlanned,
    carbPlannedG: carbPlanned,
    proteinRemainingG: remaining.proteinG,
    carbRemainingG: remaining.carbG,
    proteinRemainingPct,
    carbRemainingPct,
    shortageMeals,
  };
}
