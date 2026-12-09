import { formatMealAmountInline, serveStyle } from "@/lib/food/serve";
import { itemsNutrients } from "@/lib/nutrition/recipe";
import { mealTargets, scaleNutrients, type DailyTargets } from "@/lib/nutrition/targets";
import type { Ingredient, MealType, Nutrients, Product, RecipeItem } from "@/lib/schema/data";

export const SINGLE_INGREDIENT_MAX_G = 800;
const KCAL_LOW_RATIO = 0.85;
const KCAL_HIGH_RATIO = 1.3;
const MACRO_SHORT_RATIO = 0.85;

export interface SingleIngredientDose {
  name: string;
  grams: number;
  item: RecipeItem;
  nutrients: Nutrients;
  target: Nutrients;
  amountText: string;
  warnings: string[];
}

export function perGramNutrients(ingredient: Ingredient, product?: Product): Nutrients {
  if (product?.per100g) return scaleNutrients(product.per100g, 0.01);
  return scaleNutrients(ingredient.per100g, 0.01 * (ingredient.edibleRatio || 1));
}

export function roundSingleIngredientGrams(grams: number, ingredient: Ingredient, product?: Product): number {
  const style = serveStyle(product, ingredient);
  if (style.unit === "piece") {
    const pieceG = Math.max(1, style.toGrams(1));
    let pieces = Math.max(1, Math.round(grams / pieceG));
    while (style.toGrams(pieces) > SINGLE_INGREDIENT_MAX_G && pieces > 1) pieces -= 1;
    return style.toGrams(pieces);
  }
  if (style.unit === "ml") return Math.max(1, Math.min(SINGLE_INGREDIENT_MAX_G, Math.round(grams)));
  const rounded = Math.max(5, Math.round(grams / 5) * 5);
  return Math.min(SINGLE_INGREDIENT_MAX_G, rounded);
}

export function mealSlotTarget(daily: Nutrients, split: Record<string, number>, mealType: MealType): Nutrients {
  const byMeal = mealTargets(daily, split);
  return byMeal[mealType] ?? scaleNutrients(daily, 0);
}

function gramsForMacro(targetG: number, perG: number): number | undefined {
  if (targetG <= 0 || perG <= 0) return undefined;
  const grams = targetG / perG;
  if (!Number.isFinite(grams) || grams > SINGLE_INGREDIENT_MAX_G) return undefined;
  return grams;
}

export function doseSingleIngredient(input: {
  ingredient: Ingredient;
  product?: Product;
  daily: Nutrients | DailyTargets;
  mealType: MealType;
  mealSplit: Record<string, number>;
}): SingleIngredientDose {
  const { ingredient, product, daily, mealType, mealSplit } = input;
  const name = product?.name ?? ingredient.name;
  const target = mealSlotTarget(daily, mealSplit, mealType);
  const perG = perGramNutrients(ingredient, product);

  const macroDrivers = [
    gramsForMacro(target.proteinG, perG.proteinG),
    gramsForMacro(target.carbG, perG.carbG),
  ].filter((g): g is number => g !== undefined);

  let grams = macroDrivers.length > 0 ? Math.max(...macroDrivers) : 0;
  const kcalPerG = perG.kcal;
  const kcalFromMacros = grams * kcalPerG;
  const warnings: string[] = [];

  if (kcalPerG > 0 && grams > 0 && kcalFromMacros > target.kcal * KCAL_HIGH_RATIO) {
    warnings.push("这顿热量会偏高一点，后面几餐会减量");
  } else if (kcalPerG > 0 && (grams === 0 || kcalFromMacros < target.kcal * KCAL_LOW_RATIO)) {
    grams = target.kcal / kcalPerG;
  }

  grams = Math.min(SINGLE_INGREDIENT_MAX_G, Math.max(grams, 1));
  grams = roundSingleIngredientGrams(grams, ingredient, product);

  const item: RecipeItem = { ingredientId: ingredient.id, grams, productId: product?.id };
  const nutrients = itemsNutrients([item], new Map([[ingredient.id, ingredient]]), product ? new Map([[product.id, product]]) : undefined);

  const shortMacros: string[] = [];
  if (target.proteinG > 0 && nutrients.proteinG < target.proteinG * MACRO_SHORT_RATIO) shortMacros.push("蛋白");
  if (target.carbG > 0 && nutrients.carbG < target.carbG * MACRO_SHORT_RATIO) shortMacros.push("碳水");
  if (shortMacros.length > 0) {
    warnings.push(`这顿${shortMacros.join("/")}还会差一点，后面几餐会补`);
  }

  const style = serveStyle(product, ingredient);
  const amountText = formatMealAmountInline(grams, style);

  return { name, grams, item, nutrients, target, amountText, warnings };
}

export function formatSingleIngredientPreview(dose: SingleIngredientDose): string {
  const { amountText, nutrients } = dose;
  return `约 ${amountText} · 蛋白 ${Math.round(nutrients.proteinG)}g / 碳水 ${Math.round(nutrients.carbG)}g · 约 ${Math.round(nutrients.kcal)} 千卡`;
}
