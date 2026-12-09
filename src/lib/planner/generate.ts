import { addDaysKey, diffDays, enumerateDays } from "@/lib/dates";
import { dayGroupScore, groupGrams } from "@/lib/nutrition/foodGroups";
import { minimalVegetables, type FiberStyle } from "@/lib/nutrition/fiber";
import { MEALS_FOR_COUNT, MODE_CONFIG } from "@/lib/nutrition/modes";
import { isSnackFriendly, isSnackMeal } from "@/lib/nutrition/snack";
import { itemsGrams, itemsNutrients, scaleItems } from "@/lib/nutrition/recipe";
import { scaleNutrients } from "@/lib/nutrition/targets";
import {
  mealEntryId,
  syncMealFromDishes,
  type Ingredient,
  type InventoryItem,
  type MealDish,
  type MealEntry,
  type MealType,
  type Mode,
  type Nutrients,
  type Product,
  type Recipe,
  type RecipeItem,
  type Settings,
} from "@/lib/schema/data";
import { grossGrams } from "@/lib/inventory/consume";
import { applyItemsToStock, applyMealToStock, capStockForDate, initIngredientStock, recipeFitsStock } from "@/lib/inventory/availability";
import { lastTripOnOrBefore } from "@/lib/shopping/schedule";
import { computeDayBudgets, eatOutKcal, eatOutNutrients } from "./eatOut";
import { hashString, mulberry32, weightedPick } from "./random";

export interface PlanInput {
  weekStart: string;
  /** 生成区间结束日（含），默认 weekStart 起 7 天。采购周期用「下次采购前一天」。 */
  untilDate?: string;
  /** 只重新生成该日期及之后的餐（之前的保持不变）。 */
  fromDate: string;
  mode: Mode;
  fiberStyle?: FiberStyle;
  daily: Nutrients;
  settings: Settings;
  recipes: Recipe[];
  ingredients: Ingredient[];
  products?: Product[];
  inventory: InventoryItem[];
  existing: MealEntry[];
  tripDates: string[];
  seed: number;
  now: string;
  /** 只重排这些餐位（换一个）；未提供时重排所有可重排的餐位。 */
  onlyIds?: Set<string>;
  /** 每个餐位要避开的菜谱 id 列表（换餐时避开当前菜）。 */
  avoid?: Record<string, string | string[]>;
  /** 本段开始日之前的在家餐（用于扣库存）。 */
  priorEntries?: MealEntry[];
}

function stockHeadroomBonus(items: RecipeItem[], stock: Map<string, number>, ing: Map<string, Ingredient>): number {
  let headroom = 2;
  for (const item of items) {
    const need = grossGrams(item.grams, ing.get(item.ingredientId));
    if (need <= 0) continue;
    const have = stock.get(item.ingredientId) ?? 0;
    headroom = Math.min(headroom, have / need);
  }
  return Math.min(1.5, headroom * 0.35);
}

/** 在已扣过旧用料的模拟库存上，能否改成新份量。 */
function scaledItemsFitStock(
  oldItems: RecipeItem[],
  newItems: RecipeItem[],
  stock: Map<string, number>,
  ing: Map<string, Ingredient>,
): boolean {
  const sim = new Map(stock);
  for (const item of oldItems) {
    const g = grossGrams(item.grams, ing.get(item.ingredientId));
    sim.set(item.ingredientId, (sim.get(item.ingredientId) ?? 0) + g);
  }
  return recipeFitsStock(newItems, sim, ing);
}

function avoidSet(avoid: PlanInput["avoid"], slotId: string): Set<string> {
  const raw = avoid?.[slotId];
  if (!raw) return new Set();
  return new Set(Array.isArray(raw) ? raw : [raw]);
}

function entryRecipeIds(entry: MealEntry): string[] {
  if (entry.dishes?.length) return entry.dishes.map((d) => d.recipeId).filter((id): id is string => Boolean(id));
  return entry.recipeId ? [entry.recipeId] : [];
}

/** 为单餐挑选多道独立菜品，累加接近热量目标。 */
function pickDishesForSlot(
  pool: Recipe[],
  target: Nutrients,
  date: string,
  dayItems: RecipeItem[],
  dayProteins: Set<string>,
  used: Set<string>,
  stock: Map<string, number>,
  ctx: Ctx,
  blocked: Set<string>,
  dishCap: number,
): MealDish[] {
  const dishes: MealDish[] = [];
  let remainingKcal = target.kcal;
  const localItems = [...dayItems];
  const localProteins = new Set(dayProteins);
  const picked = new Set<string>();
  const slotStock = new Map(stock);
  const maxDishes = Math.min(dishCap, target.kcal >= 500 ? 3 : target.kcal >= 250 ? 2 : 1);

  for (let n = 0; n < maxDishes; n++) {
    if (remainingKcal < 80 && dishes.length > 0) break;
    let candidates = pool.filter((r) => !blocked.has(r.id) && !picked.has(r.id) && !used.has(r.id));
    if (candidates.length === 0) candidates = pool.filter((r) => !blocked.has(r.id) && !picked.has(r.id));
    if (candidates.length === 0) break;

    const dishTargetKcal = dishes.length === 0 ? remainingKcal * (maxDishes > 1 ? 0.65 : 1) : remainingKcal;
    const stocked = candidates.filter((r) => {
      const scale = bestScale(ctx.baseNutrients.get(r.id)!.kcal, dishTargetKcal);
      return recipeFitsStock(scaleItems(r.items, scale), slotStock, ctx.ing);
    });
    if (stocked.length > 0) {
      candidates = stocked;
    } else if (ctx.enforceStock) {
      break;
    }

    const dishTarget = scaleNutrients(target, target.kcal > 0 ? dishTargetKcal / target.kcal : 1);
    const scored = candidates
      .map((r) => {
        const scale = bestScale(ctx.baseNutrients.get(r.id)!.kcal, dishTargetKcal);
        const items = scaleItems(r.items, scale);
        return {
          item: { recipe: r, scale },
          score: scoreCandidate(r, scale, dishTarget, date, localItems, localProteins, ctx) + stockHeadroomBonus(items, slotStock, ctx.ing),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    if (scored.length === 0) break;
    const pick = weightedPick(scored, ctx.rand);
    const items = scaleItems(pick.recipe.items, pick.scale);
    dishes.push({
      id: `${date}_${pick.recipe.id}_${n}`,
      recipeId: pick.recipe.id,
      name: pick.recipe.name,
      items,
      scale: pick.scale,
    });
    picked.add(pick.recipe.id);
    used.add(pick.recipe.id);
    items.forEach((i) => {
      localItems.push(i);
      ctx.usedIngredients.add(i.ingredientId);
    });
    applyItemsToStock(slotStock, items, ctx.ing);
    const p = mainProtein(items, ctx.ing);
    if (p) localProteins.add(p);
    remainingKcal -= itemsNutrients(items, ctx.ing, ctx.products).kcal;
  }
  return dishes;
}

const PROTEIN_CATS = new Set(["meat", "seafood", "egg", "bean"]);

function recipeMealType(slot: MealType): Recipe["mealTypes"][number] {
  return slot === "snack2" ? "snack" : slot;
}

function mainProtein(items: RecipeItem[], ing: Map<string, Ingredient>): string | null {
  let best: RecipeItem | null = null;
  for (const i of items) {
    const c = ing.get(i.ingredientId)?.category;
    if (c && PROTEIN_CATS.has(c) && (!best || i.grams > best.grams)) best = i;
  }
  return best?.ingredientId ?? null;
}

/** 食材能放到采购后第几天：可冷冻的按冷冻保质期，否则按原保质期。 */
export function usableDays(ing: Ingredient): number {
  if (ing.storage === "freezer") return ing.shelfLifeDays;
  if (ing.freezable && ing.frozenShelfLifeDays) return ing.frozenShelfLifeDays;
  return ing.shelfLifeDays;
}

function isFeasible(recipe: Recipe, date: string, ctx: Ctx): boolean {
  const trip = lastTripOnOrBefore(date, ctx.input.tripDates);
  if (!trip) return true;
  const since = diffDays(date, trip);
  return recipe.items.every((item) => {
    const ing = ctx.ing.get(item.ingredientId);
    if (!ing) return false;
    if (since < usableDays(ing)) return true;
    return ctx.input.inventory.some(
      (inv) => inv.status === "active" && inv.quantityG > 0 && inv.expiresAt >= date && (inv.ingredientId === ing.id || (item.productId && inv.productId === item.productId)),
    );
  });
}

interface Ctx {
  input: PlanInput;
  ing: Map<string, Ingredient>;
  products?: Map<string, Product>;
  rand: () => number;
  /** 有任一可用库存时，只推荐当前模拟库存够做的菜。 */
  enforceStock: boolean;
  /** date -> recipeIds used */
  usedByDate: Map<string, Set<string>>;
  usedIngredients: Set<string>;
  baseNutrients: Map<string, Nutrients>;
}

function scoreCandidate(recipe: Recipe, scale: number, target: Nutrients, date: string, dayItems: RecipeItem[], dayProteins: Set<string>, ctx: Ctx): number {
  const w = MODE_CONFIG[ctx.input.mode].weights;
  const n = scaleNutrients(ctx.baseNutrients.get(recipe.id)!, scale);
  const rel = (a: number, b: number) => (b > 0 ? Math.abs(a - b) / b : 0);
  const macro =
    -(rel(n.kcal, target.kcal) + rel(n.proteinG, target.proteinG) + rel(n.fatG, target.fatG) + rel(n.carbG, target.carbG)) / 2;
  const fiberStyle = ctx.input.fiberStyle ?? (ctx.input.mode === "gain" ? "low" : "standard");
  const fiberT = Math.max(8, target.fiberG);
  let fiberScore = 0;
  if (fiberStyle === "low") {
    if (n.fiberG > fiberT) fiberScore -= ((n.fiberG - fiberT) / fiberT) * 1.4;
    else fiberScore += Math.min(0.25, ((fiberT - n.fiberG) / fiberT) * 0.35);
  } else {
    fiberScore -= rel(n.fiberG, fiberT) * 0.25;
  }

  let variety = 0;
  for (const offset of [1, 2]) {
    if (ctx.usedByDate.get(addDaysKey(date, -offset))?.has(recipe.id)) variety -= offset === 1 ? 1 : 0.6;
  }
  if (ctx.usedByDate.get(date)?.has(recipe.id)) variety -= 1.5;
  const protein = mainProtein(recipe.items, ctx.ing);
  if (protein && dayProteins.has(protein)) variety -= 0.5;

  let expiry = 0;
  for (const item of recipe.items) {
    const soon = ctx.input.inventory.some(
      (inv) =>
        inv.status === "active" &&
        inv.quantityG > 0 &&
        inv.expiresAt >= date &&
        diffDays(inv.expiresAt, date) <= 3 &&
        (inv.ingredientId === item.ingredientId || (item.productId && inv.productId === item.productId)),
    );
    if (soon) expiry += 0.5;
  }

  const grams = itemsGrams(recipe.items) || 1;
  const density = Math.min(1, ((ctx.baseNutrients.get(recipe.id)!.kcal / grams) * 100) / 200);
  const modeCfg = MODE_CONFIG[ctx.input.mode];
  const prefer = modeCfg.preferTags;
  const tags = recipe.tags.filter((t) => prefer.includes(t)).length - recipe.tags.filter((t) => modeCfg.avoidTags.includes(t)).length * (fiberStyle === "low" ? 1.2 : 0.35);

  let foodGroup = 0;
  let produce = 0;
  const scaled = scaleItems(recipe.items, scale);
  const minimalVeg = minimalVegetables({ mode: ctx.input.mode, fiberStyle });
  if (minimalVeg) {
    const added = groupGrams(scaled, ctx.ing);
    produce += added.fruit / 120;
    produce -= added.vegetable / 60;
    if (recipe.tags.includes("高纤维") || recipe.tags.includes("清淡")) produce -= 0.6;
  }
  if (w.foodGroup > 0) {
    const before = groupGrams(dayItems, ctx.ing);
    const after = groupGrams([...dayItems, ...scaled], ctx.ing);
    foodGroup =
      (dayGroupScore(after, ctx.input.mode, fiberStyle) - dayGroupScore(before, ctx.input.mode, fiberStyle)) * (minimalVeg ? 1.2 : 3);
  }
  const fresh = recipe.items.filter((i) => !ctx.usedIngredients.has(i.ingredientId)).length / (recipe.items.length || 1);

  return (
    w.macro * macro +
    fiberScore +
    w.variety * variety +
    w.expiry * expiry +
    w.density * density +
    w.tags * tags +
    w.foodGroup * foodGroup +
    w.diversity * fresh +
    produce * (minimalVeg ? 0.9 : 0)
  );
}

function bestScale(recipeKcal: number, targetKcal: number): number {
  if (recipeKcal <= 0) return 1;
  return Math.min(2, Math.max(0.5, Math.round((targetKcal / recipeKcal) * 4) / 4));
}

function entryNutrients(e: MealEntry, ctx: Ctx): Nutrients {
  return itemsNutrients(e.items, ctx.ing, ctx.products);
}

/** 按营养目标随机排出一段日期的菜（默认一周，采购流程里是下次采购前的 X 天）。 */
export function generateWeek(input: PlanInput): MealEntry[] {
  const ing = new Map(input.ingredients.map((i) => [i.id, i]));
  const products = input.products?.length ? new Map(input.products.map((p) => [p.id, p])) : undefined;
  const excluded = new Set(input.settings.dietTags);
  // 永不使用「A + B」套餐名；旧预置若仍留在本地也会被排除。
  const recipes = input.recipes.filter(
    (r) =>
      r.items.length > 0 &&
      !r.name.includes("+") &&
      r.items.every((i) => ing.has(i.ingredientId) && !excluded.has(i.ingredientId)),
  );
  const productList = input.products ?? [];
  const stock = initIngredientStock(input.inventory, productList, input.weekStart);
  for (const e of [...(input.priorEntries ?? []), ...input.existing]) {
    if (e.kind === "home" && e.items.length > 0 && e.date < input.fromDate) applyMealToStock(stock, e, ing);
  }
  const enforceStock = input.inventory.some((i) => i.status === "active" && i.quantityG > 0);
  const ctx: Ctx = {
    input,
    ing,
    products,
    rand: mulberry32(input.seed ^ hashString(input.weekStart)),
    enforceStock,
    usedByDate: new Map(),
    usedIngredients: new Set(),
    baseNutrients: new Map(recipes.map((r) => [r.id, itemsNutrients(r.items, ing)])),
  };
  const meals = MEALS_FOR_COUNT[input.settings.mealsPerDay];
  const split = input.settings.mealSplit;
  const dates = enumerateDays(input.weekStart, input.untilDate ?? addDaysKey(input.weekStart, 6));
  const existing = new Map(input.existing.map((e) => [e.id, e]));
  const budgets = computeDayBudgets(dates, input.daily.kcal, split, meals, existing);
  const result: MealEntry[] = [];

  for (const e of input.existing) {
    if (e.date < input.weekStart && e.kind === "home") {
      const ids = entryRecipeIds(e);
      if (ids.length === 0) continue;
      if (!ctx.usedByDate.has(e.date)) ctx.usedByDate.set(e.date, new Set());
      for (const id of ids) ctx.usedByDate.get(e.date)!.add(id);
    }
  }

  for (const date of dates) {
    capStockForDate(stock, input.inventory, productList, date);
    const budget = budgets.get(date)!;
    const dayItems: RecipeItem[] = [];
    const dayProteins = new Set<string>();
    const used = ctx.usedByDate.get(date) ?? new Set<string>();
    ctx.usedByDate.set(date, used);

    const slots = meals.map((m) => {
      const id = mealEntryId(date, m);
      const prev = existing.get(id);
      const regenerable =
        date >= input.fromDate && (!prev || (prev.kind === "home" && !prev.locked && !prev.eaten)) && (!input.onlyIds || input.onlyIds.has(id));
      return { meal: m, id, prev, regenerable };
    });

    // Fixed home meals consume part of the day's home budget first.
    let fixedKcal = 0;
    let regenShare = 0;
    for (const s of slots) {
      if (!s.regenerable && s.prev?.kind === "home") {
        fixedKcal += entryNutrients(s.prev, ctx).kcal;
        s.prev.items.forEach((i) => dayItems.push(i));
        for (const id of entryRecipeIds(s.prev)) used.add(id);
        const p = mainProtein(s.prev.items, ing);
        if (p) dayProteins.add(p);
      } else if (s.regenerable) {
        regenShare += split[s.meal] ?? 0;
      }
    }
    const regenKcal = Math.max(0, budget.homeKcal - fixedKcal);
    const dayRatio = input.daily.kcal > 0 ? regenKcal / input.daily.kcal : 0;

    const dayEntries: MealEntry[] = [];
    for (const s of slots) {
      if (!s.regenerable) {
        if (s.prev) {
          dayEntries.push(s.prev);
          applyMealToStock(stock, s.prev, ing);
        }
        continue;
      }
      const share = regenShare > 0 ? (split[s.meal] ?? 0) / regenShare : 0;
      const target = scaleNutrients(input.daily, dayRatio * share);
      const type = recipeMealType(s.meal);
      const blocked = avoidSet(input.avoid, s.id);
      let pool = recipes.filter((r) => r.mealTypes.includes(type) && (!isSnackMeal(s.meal) || isSnackFriendly(r.items, ing)));
      const feasible = pool.filter((r) => isFeasible(r, date, ctx));
      if (feasible.length > 0) pool = feasible;
      const dishes = pickDishesForSlot(pool, target, date, dayItems, dayProteins, used, stock, ctx, blocked, isSnackMeal(s.meal) ? 2 : 3);
      if (dishes.length === 0) {
        dayEntries.push({
          id: s.id,
          date,
          mealType: s.meal,
          kind: "home",
          scale: 1,
          locked: false,
          eaten: false,
          items: [],
          dishes: [],
          updatedAt: input.now,
        });
        continue;
      }
      dishes.forEach((d) => {
        d.items.forEach((i) => dayItems.push(i));
        const p = mainProtein(d.items, ing);
        if (p) dayProteins.add(p);
      });
      const placed = syncMealFromDishes(
        {
          id: s.id,
          date,
          mealType: s.meal,
          kind: "home",
          locked: false,
          eaten: false,
          updatedAt: input.now,
        },
        dishes,
      );
      dayEntries.push(placed);
      applyMealToStock(stock, placed, ing);
    }

    // Day-level correction: nudge the last dish of the last regenerated meal if off by >10%.
    const regenerated = dayEntries.filter((e) => slots.find((s) => s.id === e.id)?.regenerable && e.dishes.length > 0);
    if (regenerated.length > 0 && budget.homeKcal > 0) {
      const dayKcal = dayEntries.reduce((s, e) => s + (e.kind === "home" ? entryNutrients(e, ctx).kcal : eatOutKcal(e)), 0);
      const targetDay = budget.homeKcal + budget.eatOutKcal;
      const diff = targetDay - dayKcal;
      if (Math.abs(diff) / targetDay > 0.1) {
        const last = regenerated[regenerated.length - 1];
        const lastDish = last.dishes[last.dishes.length - 1];
        const recipe = lastDish.recipeId ? recipes.find((r) => r.id === lastDish.recipeId) : undefined;
        if (recipe) {
          const base = ctx.baseNutrients.get(recipe.id)!.kcal;
          const scale = Math.min(2, Math.max(0.5, Math.round((lastDish.scale + diff / base) * 4) / 4));
          const newItems = scaleItems(recipe.items, scale);
          if (scale !== lastDish.scale && scaledItemsFitStock(lastDish.items, newItems, stock, ing)) {
            const prevItems = lastDish.items;
            lastDish.scale = scale;
            lastDish.items = newItems;
            Object.assign(last, syncMealFromDishes(last, last.dishes));
            for (const item of prevItems) {
              const g = grossGrams(item.grams, ing.get(item.ingredientId));
              stock.set(item.ingredientId, (stock.get(item.ingredientId) ?? 0) + g);
            }
            applyItemsToStock(stock, newItems, ing);
          }
        }
      }
    }
    result.push(...dayEntries);
  }
  return result;
}

export function dayNutrients(entries: MealEntry[], ingredients: Map<string, Ingredient>, products?: Map<string, Product>): Nutrients {
  return entries.reduce<Nutrients>(
    (sum, e) => {
      if (e.kind === "skip") return sum;
      const n = e.kind === "eat_out" ? eatOutNutrientsOf(e) : itemsNutrients(e.items, ingredients, products);
      return {
        kcal: sum.kcal + n.kcal,
        proteinG: sum.proteinG + n.proteinG,
        fatG: sum.fatG + n.fatG,
        carbG: sum.carbG + n.carbG,
        fiberG: sum.fiberG + n.fiberG,
      };
    },
    { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fiberG: 0 },
  );
}

function eatOutNutrientsOf(e: MealEntry): Nutrients {
  return eatOutNutrients(eatOutKcal(e));
}
