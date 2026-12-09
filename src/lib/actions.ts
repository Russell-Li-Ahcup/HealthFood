"use client";

import { addDaysKey, diffDays, enumerateDays, todayKey, weekStartOf } from "@/lib/dates";
import { shortagesForMeal } from "@/lib/inventory/availability";
import { consumeForEntry } from "@/lib/inventory/consume";
import { resolveShelfLifeDays } from "@/lib/inventory/shelf-life";
import { effectiveFiberStyle } from "@/lib/nutrition/fiber";
import { defaultMealSplit, MEALS_FOR_COUNT, MODE_CONFIG } from "@/lib/nutrition/modes";
import { scaleItems } from "@/lib/nutrition/recipe";
import { doseSingleIngredient } from "@/lib/nutrition/single-ingredient";
import { isSnackFriendly, isSnackMeal } from "@/lib/nutrition/snack";
import { computeTargets } from "@/lib/nutrition/targets";
import { dayNutrients, generateWeek, usableDays } from "@/lib/planner/generate";
import { newSeed } from "@/lib/planner/random";
import type { EatOutLevel } from "@/lib/planner/eatOut";
import {
  generateId,
  mealDishList,
  mealEntryId,
  syncMealFromDishes,
  type HealthData,
  type MealDish,
  type MealEntry,
  type MealType,
  type Mode,
  type Product,
  type Profile,
  type RecipeItem,
  type ShoppingItem,
  type ShoppingTrip,
  type StorageType,
} from "@/lib/schema/data";
import { formatMealAmountInline, serveStyle } from "@/lib/food/serve";
import { buyGForQty, shoppingBuyUnit } from "@/lib/product-count";
import { applyProductImageChange } from "@/lib/product-image";
import { reuseProduct } from "@/lib/shopping/catalog";
import { buyGForLooseQty, buyQtyForLooseGrams, buildTrips, lineFromIngredient, tripId } from "@/lib/shopping/demand";
import { cycleContaining, lastTripOnOrBefore, shoppingDates } from "@/lib/shopping/schedule";
import { removeIn, upsertIn, useDataStore } from "@/lib/store/data-store";

function seedFor(d: HealthData, weekStart: string): number {
  return d.settings.weekSeeds[weekStart] ?? 1;
}

function sameDish(a: MealDish, b: MealDish): boolean {
  if (a.recipeId !== b.recipeId || a.name !== b.name || a.scale !== b.scale || a.items.length !== b.items.length) return false;
  return a.items.every((item, i) => item.ingredientId === b.items[i].ingredientId && item.grams === b.items[i].grams && item.productId === b.items[i].productId);
}

function sameMeal(a: MealEntry, b: MealEntry): boolean {
  if (
    a.date !== b.date ||
    a.mealType !== b.mealType ||
    a.kind !== b.kind ||
    a.recipeId !== b.recipeId ||
    a.scale !== b.scale ||
    a.locked !== b.locked ||
    a.eaten !== b.eaten ||
    a.eatOutLevel !== b.eatOutLevel ||
    a.eatOutKcal !== b.eatOutKcal ||
    a.customName !== b.customName ||
    a.items.length !== b.items.length ||
    (a.dishes?.length ?? 0) !== (b.dishes?.length ?? 0)
  ) {
    return false;
  }
  if ((a.dishes?.length ?? 0) > 0) {
    return a.dishes.every((dish, i) => sameDish(dish, b.dishes[i]));
  }
  return a.items.every((item, i) => item.ingredientId === b.items[i].ingredientId && item.grams === b.items[i].grams && item.productId === b.items[i].productId);
}

function mealRecipeIds(entry: MealEntry): string[] {
  if (entry.dishes?.length) return entry.dishes.map((d) => d.recipeId).filter((id): id is string => Boolean(id));
  return entry.recipeId ? [entry.recipeId] : [];
}

/**
 * 计划采购日 + 已完成的采购日。若最近一次计划采购没有完成（例如刚开始使用），
 * 加一次"今天补充采购"，保证今天到下次采购之间的餐也有食材。
 */
export function effectiveTripDates(
  d: Pick<HealthData, "settings" | "shoppingTrips">,
  weekStart: string,
  today = todayKey(),
): string[] {
  const base = [-7, 0, 7, 14].flatMap((o) => shoppingDates(addDaysKey(weekStart, o), d.settings.shopping));
  const done = d.shoppingTrips.filter((t) => t.status === "done").map((t) => t.date);
  const all = new Set([...base, ...done]);
  const prev = lastTripOnOrBefore(today, base);
  const covered = prev === today || d.shoppingTrips.some((t) => t.status === "done" && (!prev || t.date >= prev) && t.date <= today);
  if (!covered) all.add(today);
  return [...all].sort();
}

function tripDatesFor(d: HealthData, weekStart: string): string[] {
  return effectiveTripDates(d, weekStart);
}

interface PlanOptions {
  weekStart?: string;
  untilDate?: string;
  fromDate?: string;
  reseed?: boolean;
  onlyIds?: Set<string>;
  avoid?: Record<string, string | string[]>;
}

export function cycleFromData(d: Pick<HealthData, "settings" | "shoppingTrips">, around = todayKey()) {
  return cycleContaining(effectiveTripDates(d, weekStartOf(around), around), around);
}

/** 按营养目标随机生成「这次采购覆盖的 X 天」菜品，并据此重算采购量。 */
export function planWeekIn(d: HealthData, now: string, opts: PlanOptions = {}): HealthData {
  if (!d.profile) return d;
  const today = todayKey();
  const cycle =
    opts.weekStart && opts.untilDate
      ? { start: opts.weekStart, end: opts.untilDate }
      : opts.weekStart
        ? { start: opts.weekStart, end: addDaysKey(opts.weekStart, 6) }
        : cycleFromData(d, opts.fromDate ?? today);
  let data = d;
  if (opts.reseed) {
    data = { ...data, settings: { ...data.settings, weekSeeds: { ...data.settings.weekSeeds, [cycle.start]: newSeed() }, updatedAt: now } };
  }
  const days = new Set(enumerateDays(cycle.start, cycle.end));
  const prevDays = new Set([addDaysKey(cycle.start, -1), addDaysKey(cycle.start, -2)]);
  const existing = data.mealEntries.filter((e) => days.has(e.date) || prevDays.has(e.date));
  const fromDate = opts.fromDate ?? (cycle.start > today ? cycle.start : today);
  const entries = generateWeek({
    weekStart: cycle.start,
    untilDate: cycle.end,
    fromDate,
    mode: data.profile!.mode,
    fiberStyle: effectiveFiberStyle(data.profile!),
    daily: computeTargets(data.profile!, data.weightLogs),
    settings: data.settings,
    recipes: data.recipes,
    ingredients: data.ingredients,
    products: data.products,
    inventory: data.inventory,
    priorEntries: data.mealEntries.filter((e) => e.date < cycle.start && e.kind === "home" && e.items.length > 0),
    existing,
    tripDates: tripDatesFor(data, weekStartOf(cycle.start)),
    seed: opts.avoid ? newSeed() : seedFor(data, cycle.start),
    now,
    onlyIds: opts.onlyIds,
    avoid: opts.avoid,
  });
  const before = new Map(data.mealEntries.map((e) => [e.id, e]));
  const changed = entries.filter((e) => {
    const prev = before.get(e.id);
    return !prev || !sameMeal(prev, e);
  });
  const keep = new Set(entries.map((e) => e.id));
  const stale = data.mealEntries.filter((e) => days.has(e.date) && e.date >= fromDate && !keep.has(e.id) && !e.eaten).map((e) => e.id);
  data = upsertIn(data, "mealEntries", changed, now);
  if (stale.length > 0 && !opts.onlyIds) data = removeIn(data, "mealEntries", stale, now);
  if (!opts.onlyIds) data = cascadeShortageMealsAfter(data, now, fromDate, cycle.end, false);
  return syncTripsIn(data, now);
}

/** 重新计算今天之后所有计划中的采购行程。 */
export function syncTripsIn(d: HealthData, now: string): HealthData {
  const today = todayKey();
  const weekStart = weekStartOf(today);
  const dates = [...new Set(tripDatesFor(d, weekStart))].sort();
  const profile = d.profile;
  const daily = profile ? computeTargets(profile, d.weightLogs) : undefined;
  const trips = buildTrips({
    tripDates: dates,
    skippedTripDates: d.settings.shopping.skippedTripDates,
    mode: profile?.mode,
    profile: profile ?? undefined,
    dailyKcal: daily?.kcal,
    entries: d.mealEntries,
    ingredients: d.ingredients,
    products: d.products,
    inventory: d.inventory,
    existingTrips: d.shoppingTrips,
    today,
    now,
  }).filter((t) => t.status === "done" || t.items.length > 0 || t.date <= addDaysKey(today, 14));
  const ids = new Set(trips.map((t) => t.id));
  const byId = new Map(d.shoppingTrips.map((t) => [t.id, t]));
  const changed = trips.filter((t) => byId.get(t.id) !== t);
  const stale = d.shoppingTrips
    .filter((t) => {
      if (t.status !== "planned") return false;
      if (t.items.some((i) => i.productId || i.manual)) return false;
      return t.date < today || !ids.has(t.id);
    })
    .map((t) => t.id);
  let data = upsertIn(d, "shoppingTrips", changed, now);
  if (stale.length > 0) data = removeIn(data, "shoppingTrips", stale, now);
  return data;
}

/** 保证有一份可以往里加商品的清单（下次采购日，没有就用今天）。 */
export function ensureOpenTripIn(d: HealthData, now: string): { data: HealthData; trip: ShoppingTrip } {
  const today = todayKey();
  const open = [...d.shoppingTrips]
    .filter((t) => t.status === "planned")
    .sort((a, b) => (a.date >= today && b.date >= today ? a.date.localeCompare(b.date) : a.date >= today ? -1 : b.date >= today ? 1 : b.date.localeCompare(a.date)));
  if (open[0]) return { data: d, trip: open[0] };
  const dates = tripDatesFor(d, weekStartOf(today));
  const date = dates.find((x) => x >= today) ?? today;
  const trip: ShoppingTrip = {
    id: tripId(date),
    date,
    coversFrom: date,
    coversTo: addDaysKey(date, 6),
    status: "planned",
    items: [],
    updatedAt: now,
  };
  return { data: upsertIn(d, "shoppingTrips", [trip], now), trip };
}

function productLine(product: Omit<Product, "updatedAt">, qty = 1, extra: Partial<ShoppingItem> = {}): ShoppingItem {
  const buyQty = Math.max(1, qty);
  const packG = product.packG;
  const ing = store().data.ingredients.find((i) => i.id === product.ingredientId);
  const buyG = buyGForQty(product as Product, buyQty, ing);
  return {
    ingredientId: product.ingredientId,
    productId: product.id,
    manual: true,
    qtyLocked: true,
    packG,
    needG: extra.needG ?? 0,
    buyQty,
    buyUnit: shoppingBuyUnit(product as Product, ing),
    buyG,
    estPrice: product.price !== undefined ? buyQty * product.price : undefined,
    checked: false,
    freeze: false,
    ...extra,
  };
}

const store = () => useDataStore.getState();

export async function refreshTrips() {
  await store().update((d, now) => syncTripsIn(d, now));
}

export async function generatePlan(reseed = false, around?: string) {
  await store().update((d, now) => {
    const c = cycleFromData(d, around ?? todayKey());
    const today = todayKey();
    return planWeekIn(d, now, {
      weekStart: c.start,
      untilDate: c.end,
      reseed,
      fromDate: today < c.start ? c.start : today,
    });
  });
}

/** 当前采购周期还没有菜时，按营养随机排出 X 天。 */
export function ensurePlansIn(d: HealthData, now: string): HealthData {
  if (!d.profile || !d.settings.onboarded) return d;
  const c = cycleFromData(d);
  const has = d.mealEntries.some((e) => e.date >= c.start && e.date <= c.end && (e.dishes?.length > 0 || e.recipeId || e.items.length > 0));
  if (has) return d;
  return planWeekIn(d, now, { weekStart: c.start, untilDate: c.end, fromDate: c.start });
}

export async function ensurePlans() {
  const d = store().data;
  if (ensurePlansIn(d, new Date().toISOString()) === d) return;
  await store().update((cur, now) => ensurePlansIn(cur, now));
}

export async function rerollMeal(entry: MealEntry) {
  const avoidIds = mealRecipeIds(entry);
  await store().update((d, now) => {
    const cycle = cycleForEntry(d, entry.date);
    const data = planWeekIn(d, now, {
      ...cycle,
      fromDate: entry.date,
      onlyIds: new Set([entry.id]),
      avoid: avoidIds.length > 0 ? { [entry.id]: avoidIds } : undefined,
    });
    return cascadeShortageMealsAfter(data, now, entry.date, cycle.untilDate, false);
  });
}

/** 重新规划某一天：未锁定、未吃的在家餐一起换一批（已锁定/已吃/外出/不吃不动）。 */
export function replanDayIn(d: HealthData, now: string, date: string): HealthData {
  const meals = MEALS_FOR_COUNT[d.settings.mealsPerDay];
  const onlyIds = new Set<string>();
  const avoid: Record<string, string | string[]> = {};
  for (const mealType of meals) {
    const id = mealEntryId(date, mealType);
    const entry = d.mealEntries.find((e) => e.id === id);
    if (!entry || entry.eaten || entry.locked || entry.kind !== "home") continue;
    onlyIds.add(id);
    const avoidIds = mealRecipeIds(entry);
    if (avoidIds.length > 0) avoid[id] = avoidIds;
  }
  if (onlyIds.size === 0) return d;
  const cycle = cycleForEntry(d, date);
  const data = planWeekIn(d, now, {
    weekStart: cycle.weekStart,
    untilDate: cycle.untilDate,
    fromDate: date,
    onlyIds,
    avoid: Object.keys(avoid).length > 0 ? avoid : undefined,
  });
  return cascadeShortageMealsAfter(data, now, date, cycle.untilDate, false);
}

export async function replanDay(date: string) {
  await store().update((d, now) => replanDayIn(d, now, date));
}

/** 为一餐指定一道或多道独立菜品（替换整餐）。 */
export async function setMealRecipes(entry: MealEntry, recipeIds: string[]) {
  await store().update((d, now) => {
    const recipes = recipeIds.map((id) => d.recipes.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    if (recipes.length === 0) return d;
    const dishes: MealDish[] = recipes.map((recipe, i) => ({
      id: `${entry.id}_d${i}`,
      recipeId: recipe.id,
      name: recipe.name,
      items: recipe.items.map((item) => ({ ...item })),
      scale: 1,
    }));
    const next = syncMealFromDishes(
      { ...entry, kind: "home", locked: true, eatOutLevel: undefined, eatOutKcal: undefined },
      dishes,
    );
    return rebalanceDay(upsertIn(d, "mealEntries", [next], now), now, entry);
  });
}

/** @deprecated 使用 setMealRecipes；保留单菜兼容。 */
export async function setMealRecipe(entry: MealEntry, recipeId: string) {
  return setMealRecipes(entry, [recipeId]);
}

function customMealTitle(items: RecipeItem[], d: HealthData): string {
  const ing = new Map(d.ingredients.map((i) => [i.id, i]));
  const products = new Map(d.products.map((p) => [p.id, p]));
  return items
    .map((item) => {
      const product = item.productId ? products.get(item.productId) : undefined;
      const ingredient = ing.get(item.ingredientId);
      const name = product?.name ?? ingredient?.name ?? "食材";
      return `${name} ${formatMealAmountInline(item.grams, serveStyle(product, ingredient))}`;
    })
    .join(" + ");
}

/** 自己配一餐：按商品/原料自由组合为一道菜，并锁定以免被随机冲掉。 */
export async function setCustomMeal(entry: MealEntry, items: RecipeItem[], opts?: { name?: string; saveRecipe?: boolean }) {
  await store().update((d, now) => {
    if (items.length === 0) return d;
    const named = (opts?.name ?? "").trim() || customMealTitle(items, d);
    let data = d;
    let recipeId: string | undefined;
    if (opts?.saveRecipe) {
      const slot: MealType = entry.mealType === "snack2" ? "snack" : entry.mealType;
      const recipe = {
        id: generateId(),
        name: named.length > 24 ? named.slice(0, 24) : named,
        mealTypes: [slot],
        tags: [] as string[],
        cookMinutes: 10,
        items,
        mine: true,
      };
      data = upsertIn(data, "recipes", [recipe], now);
      recipeId = recipe.id;
    }
    const dish: MealDish = {
      id: `${entry.id}_custom`,
      recipeId,
      name: named,
      items,
      scale: 1,
    };
    const next = syncMealFromDishes(
      { ...entry, kind: "home", locked: true, eatOutLevel: undefined, eatOutKcal: undefined },
      [dish],
    );
    return rebalanceDay(upsertIn(data, "mealEntries", [next], now), now, entry);
  });
}

/** 这顿没按菜单吃完时，记下实际吃的那一样；按本餐蛋白+碳水估用量，锁定后联动当天其余餐与采购。 */
export function setSingleIngredientMealIn(
  d: HealthData,
  now: string,
  entry: MealEntry,
  ingredientId: string,
  productId?: string,
): HealthData {
  if (!d.profile) return d;
  const ingredient = d.ingredients.find((i) => i.id === ingredientId);
  if (!ingredient) return d;
  const product = productId ? d.products.find((p) => p.id === productId) : undefined;
  const dose = doseSingleIngredient({
    ingredient,
    product,
    daily: computeTargets(d.profile, d.weightLogs),
    mealType: entry.mealType,
    mealSplit: d.settings.mealSplit,
  });
  const dish: MealDish = {
    id: `${entry.id}_single`,
    name: `${dose.name} ${dose.amountText}`,
    items: [dose.item],
    scale: 1,
  };
  const next = syncMealFromDishes(
    { ...entry, kind: "home", locked: true, eatOutLevel: undefined, eatOutKcal: undefined },
    [dish],
  );
  return cascadeAfterLockedMeal(upsertIn(d, "mealEntries", [next], now), now, next);
}

export async function setSingleIngredientMeal(entry: MealEntry, ingredientId: string, productId?: string) {
  await store().update((d, now) => setSingleIngredientMealIn(d, now, entry, ingredientId, productId));
}

/** 从某日起（可选不含当日）到周期结束，库存不够做的未锁、未吃在家餐。 */
export function shortageMealIdsAfterDate(
  d: HealthData,
  fromDate: string,
  untilDate: string,
  excludeFromDate = true,
): Set<string> {
  const ing = new Map(d.ingredients.map((i) => [i.id, i]));
  const ids = new Set<string>();
  for (const meal of d.mealEntries) {
    if (meal.date < fromDate || meal.date > untilDate) continue;
    if (excludeFromDate && meal.date === fromDate) continue;
    if (meal.kind !== "home" || meal.locked || meal.eaten || meal.items.length === 0) continue;
    if (shortagesForMeal(meal, d.inventory, d.products, d.mealEntries, ing).length > 0) ids.add(meal.id);
  }
  return ids;
}

/** @deprecated 使用 shortageMealIdsAfterDate */
export function laterShortageMealIds(d: HealthData, entry: MealEntry, untilDate: string): Set<string> {
  return shortageMealIdsAfterDate(d, entry.date, untilDate);
}

/** 缺料时，分批重排未锁餐（最多 4 轮，避免连锁缺料）。 */
export function cascadeShortageMealsAfter(
  d: HealthData,
  now: string,
  fromDate: string,
  untilDate: string,
  excludeFromDate = true,
): HealthData {
  const cycle = cycleForEntry(d, fromDate);
  let data = d;
  for (let round = 0; round < 4; round++) {
    const ids = shortageMealIdsAfterDate(data, fromDate, untilDate, excludeFromDate);
    if (ids.size === 0) break;
    const replanFrom = [...ids].map((id) => id.slice(0, 10)).sort()[0] ?? fromDate;
    data = planWeekIn(data, now, {
      weekStart: cycle.weekStart,
      untilDate: cycle.untilDate,
      fromDate: replanFrom,
      onlyIds: ids,
    });
  }
  return data;
}

/** 锁定本餐后：重排当天其余餐 → 重算采购；后续缺料则从次日重排未锁餐。 */
export function cascadeAfterLockedMeal(d: HealthData, now: string, entry: MealEntry): HealthData {
  const data = rebalanceDay(d, now, entry);
  const cycle = cycleForEntry(data, entry.date);
  return cascadeShortageMealsAfter(data, now, entry.date, cycle.untilDate);
}

export async function toggleLock(entry: MealEntry) {
  await store().upsert("mealEntries", { ...entry, locked: !entry.locked });
}

function mealContent(e: MealEntry) {
  return {
    kind: e.kind,
    dishes: e.dishes,
    items: e.items,
    recipeId: e.recipeId,
    customName: e.customName,
    scale: e.scale,
    eatOutLevel: e.eatOutLevel,
    eatOutKcal: e.eatOutKcal,
  };
}

/** 同一天两餐整餐对调（例如午餐和晚餐互换），换完两餐都锁定。已吃的餐不动。 */
export function swapMealsIn(d: HealthData, now: string, aId: string, bId: string): HealthData {
  const a = d.mealEntries.find((e) => e.id === aId);
  const b = d.mealEntries.find((e) => e.id === bId);
  if (!a || !b || a.id === b.id || a.date !== b.date || a.eaten || b.eaten) return d;
  const nextA: MealEntry = { ...a, ...mealContent(b), locked: true };
  const nextB: MealEntry = { ...b, ...mealContent(a), locked: true };
  return upsertIn(d, "mealEntries", [nextA, nextB], now);
}

export async function swapMeals(a: MealEntry, b: MealEntry) {
  await store().update((d, now) => swapMealsIn(d, now, a.id, b.id));
}

/** 把一道菜挪到同一天的另一餐；份量不变，两餐都锁定。加餐只接受适合当加餐的菜。 */
export function moveDishIn(d: HealthData, now: string, fromId: string, dishId: string, toMealType: MealType): HealthData {
  const from = d.mealEntries.find((e) => e.id === fromId);
  if (!from || from.eaten || from.kind !== "home" || from.mealType === toMealType) return d;
  const fromDishes = mealDishList(from);
  const dish = fromDishes.find((x) => x.id === dishId);
  if (!dish) return d;
  const ing = new Map(d.ingredients.map((i) => [i.id, i]));
  if (isSnackMeal(toMealType) && !isSnackFriendly(dish.items, ing)) return d;

  const toId = mealEntryId(from.date, toMealType);
  const to = d.mealEntries.find((e) => e.id === toId);
  if (to?.eaten) return d;
  const toDishes = to && to.kind === "home" ? mealDishList(to) : [];

  const rest = fromDishes.filter((x) => x.id !== dishId);
  const nextFrom = syncMealFromDishes({ ...from, customName: undefined, locked: rest.length > 0 }, rest);
  const base: MealEntry = to ?? {
    id: toId,
    date: from.date,
    mealType: toMealType,
    kind: "home",
    scale: 1,
    locked: false,
    eaten: false,
    items: [],
    dishes: [],
    updatedAt: now,
  };
  const moved = { ...dish, id: `${toId}_${generateId()}` };
  const nextTo = syncMealFromDishes(
    { ...base, kind: "home", customName: undefined, locked: true, eatOutLevel: undefined, eatOutKcal: undefined },
    [...toDishes, moved],
  );
  return upsertIn(d, "mealEntries", [nextFrom, nextTo], now);
}

export async function moveDish(from: MealEntry, dishId: string, toMealType: MealType) {
  await store().update((d, now) => moveDishIn(d, now, from.id, dishId, toMealType));
}

/** 改变餐的类型（在家/外出/跳过）后，重排当天其余未锁定的餐以平衡热量。 */
export async function setMealKind(entry: MealEntry, kind: MealEntry["kind"], eatOut?: { level: EatOutLevel; kcal?: number }) {
  await store().update((d, now) => {
    const next: MealEntry = {
      ...entry,
      kind,
      eatOutLevel: kind === "eat_out" ? eatOut?.level : undefined,
      eatOutKcal: kind === "eat_out" ? eatOut?.kcal : undefined,
      items: kind === "home" ? entry.items : [],
      dishes: kind === "home" ? entry.dishes ?? [] : [],
      recipeId: kind === "home" ? entry.recipeId : undefined,
      customName: kind === "home" ? entry.customName : undefined,
      locked: kind === "home" ? entry.locked : false,
    };
    let data = upsertIn(d, "mealEntries", [next], now);
    if (kind === "home" && mealRecipeIds(next).length === 0 && next.items.length === 0) {
      data = planWeekIn(data, now, { ...cycleForEntry(data, entry.date), fromDate: entry.date, onlyIds: new Set([entry.id]) });
    }
    return rebalanceDay(data, now, entry, kind === "eat_out");
  });
}

/** 重排当天及（外出时）后两天未锁定、未吃的在家餐。 */
function rebalanceDay(d: HealthData, now: string, entry: MealEntry, includeNextDays = false): HealthData {
  const dates = new Set([entry.date, ...(includeNextDays ? [addDaysKey(entry.date, 1), addDaysKey(entry.date, 2)] : [])]);
  const ids = new Set(
    d.mealEntries.filter((e) => dates.has(e.date) && e.id !== entry.id && e.kind === "home" && !e.locked && !e.eaten).map((e) => e.id),
  );
  if (ids.size === 0) return syncTripsIn(d, now);
  return planWeekIn(d, now, { ...cycleForEntry(d, entry.date), fromDate: entry.date, onlyIds: ids });
}

function cycleForEntry(d: HealthData, date: string) {
  const c = cycleContaining(effectiveTripDates(d, weekStartOf(date), date), date);
  return { weekStart: c.start, untilDate: c.end };
}

export async function markEaten(entry: MealEntry, eaten: boolean) {
  await store().update((d, now) => {
    let data = upsertIn(d, "mealEntries", [{ ...entry, eaten }], now);
    if (eaten && entry.kind === "home") {
      const ing = new Map(d.ingredients.map((i) => [i.id, i]));
      const products = new Map(d.products.map((p) => [p.id, p]));
      const changed = consumeForEntry(d.inventory, entry, ing, products);
      if (changed.length > 0) data = upsertIn(data, "inventory", changed, now);
    }
    return data;
  });
}

export async function markPastMealsEaten() {
  const today = todayKey();
  const pending = store().data.mealEntries.filter((e) => e.date < today && !e.eaten && e.kind === "home");
  await store().update((d, now) => {
    const ing = new Map(d.ingredients.map((i) => [i.id, i]));
    const products = new Map(d.products.map((p) => [p.id, p]));
    let data = d;
    for (const e of pending) {
      data = upsertIn(data, "mealEntries", [{ ...e, eaten: true }], now);
      const changed = consumeForEntry(data.inventory, e, ing, products);
      if (changed.length > 0) data = upsertIn(data, "inventory", changed, now);
    }
    return data;
  });
}

export const itemKey = (i: Pick<ShoppingItem, "ingredientId" | "productId" | "manual">) => `${i.manual ? "m:" : ""}${i.productId ?? i.ingredientId ?? ""}`;

export async function toggleTripItem(tripId: string, key: string) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip) return d;
    const items = trip.items.map((i) => (itemKey(i) === key ? { ...i, checked: !i.checked } : i));
    return upsertIn(d, "shoppingTrips", [{ ...trip, items }], now);
  });
}

export async function saveProduct(product: Omit<Product, "updatedAt">) {
  await store().update((d, now) => {
    const prev = d.products.find((p) => p.id === product.id);
    const body = applyProductImageChange(prev, product);
    return upsertIn(d, "products", [{ ...body, updatedAt: now } as Product], now);
  });
}

/** 把一件完整商品写进清单。同名会沿用已有档案。没有打开的采购日时会自动建一份。 */
export async function addProductToList(product: Omit<Product, "updatedAt">, targetTripId?: string, qty = 1) {
  await store().update((d, now) => {
    const saved = reuseProduct(d.products, product);
    let data = upsertIn(d, "products", [{ ...saved, updatedAt: now } as Product], now);
    const ensured = targetTripId
      ? { data, trip: data.shoppingTrips.find((t) => t.id === targetTripId) }
      : ensureOpenTripIn(data, now);
    const open = ensured.trip;
    if (!open || open.status === "done") return data;
    data = ensured.data;
    const trip = data.shoppingTrips.find((t) => t.id === open.id) ?? open;
    const existing = trip.items.find((i) => i.productId === saved.id);
    if (existing) {
      const buyQty = existing.buyQty + Math.max(1, Math.round(qty));
      const ing = saved.ingredientId ? data.ingredients.find((x) => x.id === saved.ingredientId) : undefined;
      const packG = existing.packG ?? saved.packG;
      const buyG = buyGForQty(saved as Product, buyQty, ing);
      const items = trip.items.map((i) =>
        i.productId === saved.id
          ? { ...i, buyQty, packG, buyG, qtyLocked: true, estPrice: saved.price !== undefined ? buyQty * saved.price : undefined }
          : i,
      );
      return upsertIn(data, "shoppingTrips", [{ ...trip, items }], now);
    }
    return upsertIn(data, "shoppingTrips", [{ ...trip, items: [...trip.items, productLine(saved, qty)] }], now);
  });
}

/** 把散装食材写进清单（不建商品档案）。同一食材已在清单上时累加数量。 */
export async function addLooseToList(ingredientId: string, grams: number, targetTripId?: string) {
  await store().update((d, now) => {
    const ingredient = d.ingredients.find((i) => i.id === ingredientId);
    if (!ingredient) return d;
    const ensured = targetTripId
      ? { data: d, trip: d.shoppingTrips.find((t) => t.id === targetTripId) }
      : ensureOpenTripIn(d, now);
    const open = ensured.trip;
    if (!open || open.status === "done") return d;
    const data = ensured.data;
    const trip = data.shoppingTrips.find((t) => t.id === open.id) ?? open;
    const addQty = buyQtyForLooseGrams(ingredient, grams);
    const existing = trip.items.find((i) => i.ingredientId === ingredientId && !i.productId);
    if (existing) {
      const buyQty = existing.buyQty + addQty;
      const buyG = buyGForLooseQty(ingredient, buyQty);
      const items = trip.items.map((i) =>
        i === existing ? { ...i, buyQty, buyG, buyUnit: ingredient.purchaseUnit, qtyLocked: true, manual: true } : i,
      );
      return upsertIn(data, "shoppingTrips", [{ ...trip, items }], now);
    }
    const line = lineFromIngredient(ingredient, {
      needG: grams,
      buyQty: addQty,
      checked: false,
      freeze: false,
      manual: true,
      qtyLocked: true,
    });
    return upsertIn(data, "shoppingTrips", [{ ...trip, items: [...trip.items, line] }], now);
  });
}

/** 把某一行指定成你实际买的整包商品。 */
export async function assignProduct(targetTripId: string, ingredientId: string, product: Omit<Product, "updatedAt">) {
  await store().update((d, now) => {
    let data = upsertIn(d, "products", [product], now);
    const trip = data.shoppingTrips.find((t) => t.id === targetTripId);
    if (trip && trip.status === "planned") {
      const existing = trip.items.find((i) => i.ingredientId === ingredientId && !i.manual);
      const rest = trip.items.filter((i) => !(i.ingredientId === ingredientId && !i.manual) && i.productId !== product.id);
      const line = productLine(product, existing?.buyQty || 1, { manual: false, qtyLocked: false, needG: existing?.needG ?? 0 });
      data = upsertIn(data, "shoppingTrips", [{ ...trip, items: [...rest, line] }], now);
    }
    return data;
  });
}

export async function setItemFreeze(tripId: string, key: string, freeze: boolean) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip || trip.status === "done") return d;
    const items = trip.items.map((i) => {
      if (itemKey(i) !== key) return i;
      return { ...i, freeze, warning: freeze ? i.warning ?? "冰箱较满，买回后请分装冷冻" : i.warning };
    });
    return upsertIn(d, "shoppingTrips", [{ ...trip, items }], now);
  });
}

export async function setPackCount(tripId: string, key: string, packs: number) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip || trip.status === "done") return d;
    const buyQty = Math.max(0, Math.round(packs));
    const items = trip.items.map((i) => {
      if (itemKey(i) !== key) return i;
      const product = i.productId ? d.products.find((p) => p.id === i.productId) : undefined;
      const ingredient = i.ingredientId
        ? d.ingredients.find((x) => x.id === i.ingredientId)
        : product?.ingredientId
          ? d.ingredients.find((x) => x.id === product.ingredientId)
          : undefined;
      const packG = i.packG ?? product?.packG;
      const price = product?.price;
      const buyG = product
        ? buyGForQty(product, buyQty, ingredient)
        : ingredient
          ? buyGForLooseQty(ingredient, buyQty)
          : packG
            ? buyQty * packG
            : buyQty;
      return {
        ...i,
        buyQty,
        packG,
        buyG,
        buyUnit: product ? i.buyUnit : (ingredient?.purchaseUnit ?? i.buyUnit),
        qtyLocked: true,
        estPrice: price !== undefined ? buyQty * price : i.estPrice,
      };
    });
    return upsertIn(d, "shoppingTrips", [{ ...trip, items }], now);
  });
}

export async function addManualProduct(targetTripId: string, product: Omit<Product, "updatedAt">) {
  await addProductToList(product, targetTripId);
}

export async function removeListItem(targetTripId: string, key: string) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === targetTripId);
    if (!trip) return d;
    return upsertIn(d, "shoppingTrips", [{ ...trip, items: trip.items.filter((i) => itemKey(i) !== key) }], now);
  });
}

export async function removeManualItem(targetTripId: string, key: string) {
  await removeListItem(targetTripId, key);
}

export async function toggleProductRepeat(productId: string) {
  await store().update((d, now) => {
    const product = d.products.find((p) => p.id === productId);
    if (!product) return d;
    const data = upsertIn(d, "products", [{ ...product, repeat: !product.repeat }], now);
    return syncTripsIn(data, now);
  });
}

/** 从商品档案删除；采购清单里对应行也会拿掉，历史已完成的采购仍保留名称。 */
export async function deleteProduct(productId: string) {
  await store().update((d, now) => {
    let data = removeIn(d, "products", [productId], now);
    const changed = data.shoppingTrips
      .filter((t) => t.status === "planned" && t.items.some((i) => i.productId === productId))
      .map((t) => ({ ...t, items: t.items.filter((i) => i.productId !== productId) }));
    if (changed.length > 0) data = upsertIn(data, "shoppingTrips", changed, now);
    return data;
  });
}

function lotQuantityG(item: ShoppingItem, product?: Product, ingredient?: { unitWeightG: number; purchaseUnit: string }): number {
  if (item.buyG > 0) return item.buyG;
  if (product) return buyGForQty(product, item.buyQty, ingredient as import("@/lib/schema/data").Ingredient | undefined);
  const packG = item.packG;
  if (packG) return item.buyQty * packG;
  if (ingredient && ingredient.purchaseUnit !== "g") return item.buyQty * (ingredient.unitWeightG || 1);
  return item.buyQty;
}

/** 完成采购：按买到的商品写入库存（和清单同一件），冷冻的按冷冻保质期算到期日。 */
export async function completeTrip(tripId: string, items: ShoppingItem[], purchasedAt: string) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip) return d;
    const ing = new Map(d.ingredients.map((i) => [i.id, i]));
    const inventory = items
      .filter((i) => i.buyQty > 0 && (i.productId || i.ingredientId))
      .map((i) => {
        const product = i.productId ? d.products.find((p) => p.id === i.productId) : undefined;
        const ingredientId = i.ingredientId || product?.ingredientId;
        const ingredient = ingredientId ? ing.get(ingredientId) : undefined;
        const quantityG = lotQuantityG(i, product, ingredient);
        const storage: StorageType = i.freeze ? "freezer" : (ingredient?.storage ?? "fridge");
        const { days } = resolveShelfLifeDays({
          ingredient,
          storage,
          userDays: i.shelfLifeDays,
        });
        return {
          id: generateId(),
          productId: i.productId || product?.id,
          ingredientId,
          quantityG,
          packG: i.packG ?? product?.packG,
          purchasedAt,
          expiresAt: addDaysKey(purchasedAt, days),
          shelfLifeDays: days,
          storage,
          sourceTripId: tripId,
          status: "active" as const,
        };
      })
      .filter((lot) => lot.quantityG > 0);
    const bought: Product[] = [];
    for (const i of items) {
      if (i.buyQty <= 0 || !i.productId) continue;
      const product = d.products.find((p) => p.id === i.productId);
      if (product) bought.push({ ...product, lastBoughtAt: purchasedAt, boughtCount: (product.boughtCount ?? 0) + 1 });
    }
    let data = upsertIn(d, "shoppingTrips", [{ ...trip, items, status: "done" }], now);
    if (bought.length > 0) data = upsertIn(data, "products", bought, now);
    data = upsertIn(data, "inventory", inventory, now);
    return syncTripsIn(data, now);
  });
}

export async function reopenTrip(tripId: string) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip) return d;
    const added = d.inventory.filter((i) => i.sourceTripId === tripId).map((i) => i.id);
    let data = removeIn(d, "inventory", added, now);
    const skip = d.settings.shopping.skippedTripDates.filter((x) => x !== trip.date);
    data = {
      ...data,
      settings: {
        ...data.settings,
        shopping: { ...data.settings.shopping, skippedTripDates: skip },
        updatedAt: now,
      },
    };
    data = upsertIn(data, "shoppingTrips", [{ ...trip, status: "planned" }], now);
    return syncTripsIn(data, now);
  });
}

/** 删除一趟采购（计划中的直接删；已完成的会撤销对应入库）。该采购日会记入跳过列表，避免自动重建。 */
export async function deleteShoppingTrip(tripId: string) {
  await store().update((d, now) => {
    const trip = d.shoppingTrips.find((t) => t.id === tripId);
    if (!trip) return d;
    let data = d;
    if (trip.status === "done") {
      const added = d.inventory.filter((i) => i.sourceTripId === tripId).map((i) => i.id);
      if (added.length) data = removeIn(data, "inventory", added, now);
    }
    data = removeIn(data, "shoppingTrips", [tripId], now);
    const skipped = new Set(data.settings.shopping.skippedTripDates ?? []);
    skipped.add(trip.date);
    let manualDates = data.settings.shopping.manualDates;
    if (data.settings.shopping.mode === "manual") {
      manualDates = manualDates.filter((x) => x !== trip.date);
    }
    data = {
      ...data,
      settings: {
        ...data.settings,
        shopping: { ...data.settings.shopping, skippedTripDates: [...skipped], manualDates },
        updatedAt: now,
      },
    };
    return syncTripsIn(data, now);
  });
}

/** 库存也按商品记。没有档案时会顺手建一条商品。 */
export async function saveInventoryLot(input: {
  id?: string;
  product?: Omit<Product, "updatedAt">;
  productId?: string;
  ingredientId?: string;
  quantityG: number;
  packG?: number;
  purchasedAt: string;
  expiresAt?: string;
  shelfLifeDays?: number;
  storage: StorageType;
  sourceTripId?: string;
}) {
  await store().update((d, now) => {
    let data = d;
    let productId = input.productId;
    let ingredientId = input.ingredientId;
    let packG = input.packG;
    if (input.product) {
      const saved = reuseProduct(data.products, input.product);
      data = upsertIn(data, "products", [saved], now);
      productId = saved.id;
      ingredientId = saved.ingredientId ?? ingredientId;
      packG = saved.packG ?? packG;
    }
    const ingredient = ingredientId ? data.ingredients.find((x) => x.id === ingredientId) : undefined;
    let expiresAt: string;
    let shelfLifeDays: number;
    if (input.shelfLifeDays !== undefined) {
      const { days } = resolveShelfLifeDays({
        ingredient,
        storage: input.storage,
        userDays: input.shelfLifeDays,
      });
      shelfLifeDays = days;
      expiresAt = input.expiresAt ?? addDaysKey(input.purchasedAt, days);
    } else if (input.expiresAt !== undefined) {
      expiresAt = input.expiresAt;
      shelfLifeDays = Math.max(1, Math.round(diffDays(expiresAt, input.purchasedAt)));
    } else {
      const { days } = resolveShelfLifeDays({ ingredient, storage: input.storage });
      shelfLifeDays = days;
      expiresAt = addDaysKey(input.purchasedAt, days);
    }
    return upsertIn(
      data,
      "inventory",
      [
        {
          id: input.id ?? generateId(),
          productId,
          ingredientId,
          quantityG: input.quantityG,
          packG,
          purchasedAt: input.purchasedAt,
          expiresAt,
          shelfLifeDays,
          storage: input.storage,
          sourceTripId: input.sourceTripId,
          status: "active",
        },
      ],
      now,
    );
  });
}

export async function switchMode(mode: Mode, resetMeals: boolean) {
  await store().update((d, now) => {
    if (!d.profile || d.profile.mode === mode) return d;
    const today = todayKey();
    const weight = [...d.weightLogs].sort((a, b) => b.date.localeCompare(a.date))[0]?.weightKg ?? d.profile.weightKg;
    const meals = MODE_CONFIG[mode].defaultMealsPerDay;
    let data: HealthData = {
      ...d,
      profile: {
        ...d.profile,
        mode,
        calorieAdjustKcal: 0,
        modeChangedAt: today,
        lastAdjustCheck: undefined,
        baselineWeightKg: mode === "maintain" ? weight : d.profile.baselineWeightKg,
        updatedAt: now,
      },
      settings: resetMeals
        ? { ...d.settings, mealsPerDay: meals, mealSplit: defaultMealSplit(meals), mealSplitCustomized: false, updatedAt: now }
        : d.settings,
    };
    data = planWeekIn(data, now, { fromDate: today });
    return data;
  });
}

export async function applyCalorieAdjust(next: number | null) {
  await store().update((d, now) => {
    if (!d.profile) return d;
    const profile = { ...d.profile, lastAdjustCheck: todayKey(), updatedAt: now, ...(next !== null ? { calorieAdjustKcal: next } : {}) };
    const data = { ...d, profile };
    return next !== null ? planWeekIn(data, now, { fromDate: todayKey() }) : data;
  });
}

/** 身高体重一变，就把今天及以后没锁定、没吃掉的餐按新目标缩放份量，菜品不变。 */
export function rescaleFutureMeals(d: HealthData, now: string): HealthData {
  if (!d.profile) return d;
  const daily = computeTargets(d.profile, d.weightLogs);
  const ing = new Map(d.ingredients.map((i) => [i.id, i]));
  const products = new Map(d.products.map((p) => [p.id, p]));
  const recipes = new Map(d.recipes.map((r) => [r.id, r]));
  const today = todayKey();
  const dates = [...new Set(d.mealEntries.filter((e) => e.date >= today).map((e) => e.date))];
  const changed: MealEntry[] = [];
  for (const date of dates) {
    const day = d.mealEntries.filter((e) => e.date === date);
    const open = day.filter((e) => !e.eaten && !e.locked && e.kind === "home" && (e.dishes?.length > 0 || e.recipeId));
    if (open.length === 0) continue;
    const openIds = new Set(open.map((e) => e.id));
    const fixedKcal = dayNutrients(day.filter((e) => !openIds.has(e.id)), ing, products).kcal;
    const target = Math.max(0, daily.kcal - fixedKcal);
    const openKcal = dayNutrients(open, ing, products).kcal;
    if (openKcal < 1 || target <= 0) continue;
    const ratio = target / openKcal;
    if (Math.abs(ratio - 1) < 0.04) continue;
    for (const e of open) {
      const dishes = (e.dishes?.length ? e.dishes : null)?.map((dish) => {
        const recipe = dish.recipeId ? recipes.get(dish.recipeId) : undefined;
        const nextScale = Math.min(2, Math.max(0.5, Math.round(dish.scale * ratio * 4) / 4));
        if (!recipe) return { ...dish, scale: nextScale, items: dish.items.map((i) => ({ ...i, grams: i.grams * (nextScale / dish.scale) })) };
        return { ...dish, scale: nextScale, items: scaleItems(recipe.items, nextScale) };
      });
      if (dishes) {
        changed.push(syncMealFromDishes(e, dishes));
        continue;
      }
      const recipe = e.recipeId ? recipes.get(e.recipeId) : undefined;
      if (!recipe) continue;
      const nextScale = Math.min(2, Math.max(0.5, Math.round(e.scale * ratio * 4) / 4));
      if (nextScale === e.scale) continue;
      changed.push(
        syncMealFromDishes(e, [
          { id: `${e.id}_dish0`, recipeId: recipe.id, name: recipe.name, items: scaleItems(recipe.items, nextScale), scale: nextScale },
        ]),
      );
    }
  }
  const data = changed.length > 0 ? upsertIn(d, "mealEntries", changed, now) : d;
  return syncTripsIn(data, now);
}

/** 身体参数随时改：写入档案（体重同时记到今天），并按新目标调整未吃的餐。 */
export async function applyBody(patch: Partial<Profile>) {
  await store().update((d, now) => {
    if (!d.profile) return d;
    const weightChanged = patch.weightKg !== undefined && patch.weightKg !== d.profile.weightKg;
    let data: HealthData = { ...d, profile: { ...d.profile, ...patch, updatedAt: now } };
    if (weightChanged && patch.weightKg) {
      const date = todayKey();
      data = upsertIn(data, "weightLogs", [{ id: date, date, weightKg: patch.weightKg }], now);
    }
    return rescaleFutureMeals(data, now);
  });
}

export async function logWeight(date: string, weightKg: number) {
  await store().update((d, now) => {
    let data = upsertIn(d, "weightLogs", [{ id: date, date, weightKg }], now);
    if (!data.profile) return data;
    const latest = [...data.weightLogs].sort((a, b) => b.date.localeCompare(a.date))[0];
    if (latest?.date !== date) return data;
    data = { ...data, profile: { ...data.profile, weightKg, updatedAt: now } };
    return rescaleFutureMeals(data, now);
  });
}

/** 改了餐次/采购设置后，按营养重排当前采购周期里今天起的菜。 */
export async function replanCurrentWeek() {
  await store().update((d, now) => planWeekIn(d, now, { fromDate: todayKey() }));
}
