import type { Ingredient, Nutrients, Product, RecipeItem } from "@/lib/schema/data";
import { addNutrients, scaleNutrients, ZERO } from "./targets";

/** 包装「每份」营养换算成每 100g，份量的克数来自包装标注。 */
export function servingToPer100g(serving: Nutrients, servingG: number): Nutrients {
  if (servingG <= 0) return { ...serving };
  return scaleNutrients(serving, 100 / servingG);
}

export function itemsNutrients(items: RecipeItem[], ingredients: Map<string, Ingredient>, products?: Map<string, Product>): Nutrients {
  let total = ZERO;
  for (const item of items) {
    const product = item.productId ? products?.get(item.productId) : undefined;
    if (product?.per100g) {
      total = addNutrients(total, scaleNutrients(product.per100g, item.grams / 100));
      continue;
    }
    const ing = ingredients.get(item.ingredientId);
    if (ing) total = addNutrients(total, scaleNutrients(ing.per100g, (item.grams / 100) * ing.edibleRatio));
  }
  return total;
}

export function itemsGrams(items: RecipeItem[]): number {
  return items.reduce((s, i) => s + i.grams, 0);
}

export function scaleItems(items: RecipeItem[], scale: number): RecipeItem[] {
  return items.map((i) => ({ ...i, grams: Math.max(5, Math.round((i.grams * scale) / 5) * 5) }));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
