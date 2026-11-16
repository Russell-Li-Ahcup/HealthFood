import { diffDays } from "@/lib/dates";
import { usableDays } from "@/lib/planner/generate";
import { retailShelfHint } from "@/lib/shopping/shelf-guide";
import type { Category, Ingredient, InventoryItem, StorageType } from "@/lib/schema/data";

export type ShelfLifeTier = "safety" | "ambiguous" | "normal";

const SAFETY_CATEGORIES = new Set<Category>(["meat", "seafood"]);
const AMBIGUOUS_CATEGORIES = new Set<Category>(["egg", "dairy"]);

export function shelfLifeTier(ingredient?: Ingredient): ShelfLifeTier {
  if (!ingredient) return "normal";
  if (SAFETY_CATEGORIES.has(ingredient.category)) return "safety";
  if (AMBIGUOUS_CATEGORIES.has(ingredient.category)) return "ambiguous";
  return "normal";
}

export function defaultShelfLifeDays(ingredient: Ingredient | undefined, storage: StorageType): number {
  if (!ingredient) return 7;
  if (storage === "freezer") return usableDays(ingredient);
  return ingredient.shelfLifeDays;
}

function validateUserDays(
  days: number,
  tier: ShelfLifeTier,
  ingredient: Ingredient | undefined,
  storage: StorageType,
): string[] {
  const warnings: string[] = [];
  if (!ingredient) return warnings;

  const def = defaultShelfLifeDays(ingredient, storage);
  const retail = retailShelfHint(ingredient);

  if (tier === "safety") {
    const fridgeCap = storage === "freezer" ? usableDays(ingredient) : ingredient.shelfLifeDays;
    if (storage !== "freezer" && days > fridgeCap) {
      warnings.push(`偏长于食材库默认 ${fridgeCap} 天，冷藏肉禽海鲜食安风险较高，请以包装为准`);
    }
    if (storage !== "freezer" && days > retail.max) {
      warnings.push(`超过超市常见包装剩余保质期（约 ${retail.max} 天），请确认是预包装或冷冻品`);
    }
    return warnings;
  }

  if (tier === "ambiguous") {
    const low = Math.max(1, Math.floor(retail.min * 0.6));
    const high = Math.ceil(retail.max * 1.5);
    if (days < low || days > high) {
      warnings.push(`与常见包装区间（约 ${retail.min}–${retail.max} 天）差别较大，请核对包装日期`);
    }
    return warnings;
  }

  if (Math.abs(days - def) > def * 0.5) {
    warnings.push(`与默认 ${def} 天相差较大，请确认存放方式与包装说明`);
  }
  return warnings;
}

export interface ResolveShelfLifeInput {
  ingredient?: Ingredient;
  storage: StorageType;
  /** 未填或无效则按档位默认策略 */
  userDays?: number;
}

export interface ResolveShelfLifeResult {
  days: number;
  tier: ShelfLifeTier;
  warnings: string[];
  usedDefault: boolean;
}

export function resolveShelfLifeDays(input: ResolveShelfLifeInput): ResolveShelfLifeResult {
  const tier = shelfLifeTier(input.ingredient);
  const def = defaultShelfLifeDays(input.ingredient, input.storage);
  const raw = input.userDays;
  const hasUser = raw !== undefined && Number.isFinite(raw) && raw >= 1;

  let days: number;
  let usedDefault: boolean;

  if (!hasUser) {
    days = def;
    usedDefault = true;
  } else {
    days = Math.max(1, Math.round(raw!));
    usedDefault = false;
  }

  const warnings = hasUser ? validateUserDays(days, tier, input.ingredient, input.storage) : [];

  return { days, tier, warnings, usedDefault };
}

export function shelfLifeDaysFromLot(item: Pick<InventoryItem, "shelfLifeDays" | "purchasedAt" | "expiresAt">): number {
  if (item.shelfLifeDays !== undefined && item.shelfLifeDays >= 1) return item.shelfLifeDays;
  return Math.max(1, diffDays(item.expiresAt, item.purchasedAt));
}

/** 编辑表单：用户清空「天」时是否走默认（蛋类未填必须用默认）。 */
export function tierDefaultHint(tier: ShelfLifeTier, defaultDays: number): string {
  if (tier === "ambiguous") return `留空按食材库默认 ${defaultDays} 天（包装标注不一致时仍以食材库为准）`;
  if (tier === "safety") return `留空按食材库默认 ${defaultDays} 天；填得更长会提示食安风险`;
  return `留空按食材库默认 ${defaultDays} 天`;
}