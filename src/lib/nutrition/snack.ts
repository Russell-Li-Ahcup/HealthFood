import type { Category, Ingredient, MealType, RecipeItem } from "@/lib/schema/data";

/** 肉禽、水产一般不当加餐。 */
const NON_SNACK_CATEGORIES = new Set<Category>(["meat", "seafood"]);
/** 正餐主食：米饭、面条、馒头这类不当加餐；红薯、玉米、全麦面包可以。 */
const STAPLE_KEYS = new Set(["rice", "brown_rice", "noodles", "mantou", "potato"]);
const STAPLE_NAME = /米饭|大米|糙米|挂面|面条|馒头|土豆/;

export function isSnackMeal(mealType: MealType): boolean {
  return mealType === "snack" || mealType === "snack2";
}

function nonSnackReason(ingredient: Ingredient): string | null {
  if (NON_SNACK_CATEGORIES.has(ingredient.category)) return "肉类";
  if ((ingredient.presetKey && STAPLE_KEYS.has(ingredient.presetKey)) || (!ingredient.presetKey && STAPLE_NAME.test(ingredient.name))) {
    return "主食";
  }
  return null;
}

/** 不适合当加餐的原料名（含肉禽水产、米饭面条等主食）。 */
export function nonSnackIngredients(items: RecipeItem[], ing: Map<string, Ingredient>): string[] {
  const names: string[] = [];
  for (const item of items) {
    const ingredient = ing.get(item.ingredientId);
    if (ingredient && nonSnackReason(ingredient)) names.push(ingredient.name);
  }
  return names;
}

export function isSnackFriendly(items: RecipeItem[], ing: Map<string, Ingredient>): boolean {
  return nonSnackIngredients(items, ing).length === 0;
}
