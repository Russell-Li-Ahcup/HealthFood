import type { Category, Ingredient, MealEntry, Profile } from "@/lib/schema/data";
import { grossGrams } from "@/lib/inventory/consume";
import { itemsNutrients } from "@/lib/nutrition/recipe";

export type FiberStyle = "low" | "standard";

/** 增重少纤维时，这些蔬菜可当配菜少量买（如圣女果/番茄）。 */
const LIGHT_VEG_PATTERN = /番茄|圣女果|小番茄|樱桃番茄|黄瓜/;

/** 增重默认少纤维；可在档案里改回标准。 */
export function effectiveFiberStyle(profile: Pick<Profile, "mode" | "fiberStyle">): FiberStyle {
  if (profile.fiberStyle) return profile.fiberStyle;
  return profile.mode === "gain" ? "low" : "standard";
}

/** 每日膳食纤维目标（克）。少纤维策略约 8 g / 1000 千卡，标准约 14 g / 1000 千卡。 */
export function dailyFiberTargetG(kcal: number, style: FiberStyle): number {
  const per1k = style === "low" ? 8 : 14;
  return Math.max(12, Math.round((kcal / 1000) * per1k));
}

export function minimalVegetables(profile: Pick<Profile, "mode" | "fiberStyle">): boolean {
  return profile.mode === "gain" && effectiveFiberStyle(profile) === "low";
}

export function isHeavyVegetable(ingredient: Pick<Ingredient, "name" | "category">): boolean {
  if (ingredient.category !== "vegetable" && ingredient.category !== "leafy") return false;
  return !LIGHT_VEG_PATTERN.test(ingredient.name);
}

/** 本采购周期内，菜单里水果贡献的膳食纤维（克）。 */
export function fruitFiberInRange(
  entries: MealEntry[],
  coversFrom: string,
  coversTo: string,
  ingredients: Map<string, Ingredient>,
): number {
  let fiber = 0;
  for (const e of entries) {
    if (e.kind !== "home" || e.eaten || e.date < coversFrom || e.date > coversTo) continue;
    const n = itemsNutrients(e.items, ingredients);
    const fruitG = e.items.reduce((s, item) => {
      const ing = ingredients.get(item.ingredientId);
      return ing?.category === "fruit" ? s + grossGrams(item.grams, ing) : s;
    }, 0);
    const totalG = e.items.reduce((s, item) => s + item.grams, 0) || 1;
    if (fruitG > 0 && n.fiberG > 0) fiber += n.fiberG * (fruitG / totalG);
  }
  return fiber;
}

/** 水果已覆盖纤维目标时，不再为叶菜/大部分蔬菜生成采购行。 */
export function skipHeavyVegetablePurchase(
  ingredient: Ingredient,
  profile: Pick<Profile, "mode" | "fiberStyle">,
  entries: MealEntry[],
  coversFrom: string,
  coversTo: string,
  dailyKcal: number,
  ingredients: Map<string, Ingredient>,
): boolean {
  if (!minimalVegetables(profile)) return false;
  if (!isHeavyVegetable(ingredient)) return false;
  const days = Math.max(1, Math.ceil((Date.parse(coversTo) - Date.parse(coversFrom)) / 86400000) + 1);
  const target = dailyFiberTargetG(dailyKcal, "low") * days;
  const fromFruit = fruitFiberInRange(entries, coversFrom, coversTo, ingredients);
  return fromFruit >= target * 0.7;
}
