import { grossGrams } from "@/lib/inventory/consume";
import { inventoryIngredientId } from "@/lib/inventory/label";
import { MEAL_TYPES, type Ingredient, type InventoryItem, type MealEntry, type Product, type RecipeItem } from "@/lib/schema/data";

const MEAL_ORDER = new Map(MEAL_TYPES.map((m, i) => [m, i]));

function productMap(products: Product[] | Map<string, Product>): Map<string, Product> {
  return products instanceof Map ? products : new Map(products.map((p) => [p.id, p]));
}

export function entrySortKey(entry: MealEntry): string {
  const o = MEAL_ORDER.get(entry.mealType) ?? 0;
  return `${entry.date}#${String(o).padStart(2, "0")}#${entry.id}`;
}

export function initIngredientStock(inventory: InventoryItem[], products: Product[] | Map<string, Product>, asOfDate: string): Map<string, number> {
  const pmap = productMap(products);
  const stock = new Map<string, number>();
  for (const inv of inventory) {
    if (inv.status !== "active" || inv.quantityG <= 0 || inv.expiresAt < asOfDate) continue;
    const ingredientId = inventoryIngredientId(inv, pmap);
    if (!ingredientId) continue;
    stock.set(ingredientId, (stock.get(ingredientId) ?? 0) + inv.quantityG);
  }
  return stock;
}

export function applyItemsToStock(stock: Map<string, number>, items: RecipeItem[], ing: Map<string, Ingredient>): void {
  for (const item of items) {
    const g = grossGrams(item.grams, ing.get(item.ingredientId));
    stock.set(item.ingredientId, (stock.get(item.ingredientId) ?? 0) - g);
  }
}

export function applyMealToStock(stock: Map<string, number>, entry: MealEntry, ing: Map<string, Ingredient>): void {
  if (entry.kind !== "home" || entry.items.length === 0) return;
  applyItemsToStock(stock, entry.items, ing);
}

/** 跨天时按到期日收紧模拟库存，与餐格上的「库存不够」判断一致。 */
export function capStockForDate(
  stock: Map<string, number>,
  inventory: InventoryItem[],
  products: Product[] | Map<string, Product>,
  date: string,
): void {
  const available = initIngredientStock(inventory, products, date);
  for (const key of new Set([...stock.keys(), ...available.keys()])) {
    stock.set(key, Math.min(stock.get(key) ?? 0, available.get(key) ?? 0));
  }
}

export interface ShortageLine {
  ingredientId: string;
  name: string;
  needG: number;
  haveG: number;
}

export function mealStockShortages(entry: MealEntry, stock: Map<string, number>, ing: Map<string, Ingredient>): ShortageLine[] {
  if (entry.kind !== "home" || entry.items.length === 0) return [];
  const missing: ShortageLine[] = [];
  for (const item of entry.items) {
    const need = grossGrams(item.grams, ing.get(item.ingredientId));
    const have = stock.get(item.ingredientId) ?? 0;
    if (have + 0.5 < need) {
      missing.push({
        ingredientId: item.ingredientId,
        name: ing.get(item.ingredientId)?.name ?? "食材",
        needG: need,
        haveG: Math.max(0, have),
      });
    }
  }
  return missing;
}

export function recipeFitsStock(items: RecipeItem[], stock: Map<string, number>, ing: Map<string, Ingredient>): boolean {
  const sim = new Map(stock);
  for (const item of items) {
    const need = grossGrams(item.grams, ing.get(item.ingredientId));
    const have = sim.get(item.ingredientId) ?? 0;
    if (have + 0.5 < need) return false;
    sim.set(item.ingredientId, have - need);
  }
  return true;
}

/** 到本餐之前（含更早的餐次）为止，推算各食材剩余库存。 */
export function stockBeforeMeal(
  inventory: InventoryItem[],
  products: Product[],
  entries: MealEntry[],
  target: MealEntry,
  ing: Map<string, Ingredient>,
): Map<string, number> {
  const stock = initIngredientStock(inventory, products, target.date);
  const targetKey = entrySortKey(target);
  const prior = entries
    .filter((e) => e.kind === "home" && e.items.length > 0 && e.id !== target.id && entrySortKey(e) < targetKey)
    .sort((a, b) => entrySortKey(a).localeCompare(entrySortKey(b)));
  for (const e of prior) applyMealToStock(stock, e, ing);
  return stock;
}

export function shortagesForMeal(
  entry: MealEntry,
  inventory: InventoryItem[],
  products: Product[],
  entries: MealEntry[],
  ing: Map<string, Ingredient>,
): ShortageLine[] {
  return mealStockShortages(entry, stockBeforeMeal(inventory, products, entries, entry, ing), ing);
}
