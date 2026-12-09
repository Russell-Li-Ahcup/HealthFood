import { addDaysKey, diffDays, formatDay } from "@/lib/dates";
import { usableDays } from "@/lib/planner/generate";
import type { Category, Ingredient, MealEntry } from "@/lib/schema/data";

export interface RetailShelfHint {
  min: number;
  max: number;
  /** 超市常见说法 */
  blurb: string;
}

/** 超市里包装上常见剩余保质期（从购买日算），与入库后的 shelfLifeDays 分开。 */
const RETAIL_BY_CATEGORY: Record<Category, RetailShelfHint> = {
  meat: { min: 5, max: 7, blurb: "冷藏鲜肉/牛排等常见还剩 5–7 天" },
  seafood: { min: 1, max: 2, blurb: "鲜鱼虾蟹常见还剩 1–2 天，尽量当天做" },
  egg: { min: 14, max: 21, blurb: "鸡蛋常见还剩 2–3 周" },
  dairy: { min: 5, max: 10, blurb: "鲜奶、酸奶常见还剩约 5–10 天" },
  leafy: { min: 2, max: 4, blurb: "叶菜常见还剩 2–4 天" },
  vegetable: { min: 3, max: 7, blurb: "瓜果蔬菜常见还剩 3–7 天" },
  fruit: { min: 3, max: 7, blurb: "水果常见还剩 3–7 天" },
  grain: { min: 90, max: 365, blurb: "米面杂粮日期较宽松" },
  bean: { min: 3, max: 5, blurb: "豆腐等豆制品常见 3–5 天" },
  nut: { min: 60, max: 180, blurb: "坚果日期较宽松" },
  snack: { min: 90, max: 365, blurb: "包装零食日期较宽松" },
  oil: { min: 180, max: 365, blurb: "油脂日期较宽松" },
  condiment: { min: 30, max: 180, blurb: "调味酱日期视种类而定" },
  other: { min: 3, max: 7, blurb: "冷藏食品建议看包装日期" },
};

export function retailShelfHint(ingredient?: Ingredient): RetailShelfHint {
  if (!ingredient) return { min: 3, max: 7, blurb: "尽量选离今天最近的「到期/最佳食用」日期" };
  if (/牛|羊/.test(ingredient.name) && ingredient.category === "meat") {
    return { min: 5, max: 7, blurb: "超市冷藏牛肉/羊肉常见还剩 5–7 天" };
  }
  if (/鸡|鸭|鹅/.test(ingredient.name) && ingredient.category === "meat") {
    return { min: 2, max: 4, blurb: "超市冷藏禽肉常见还剩 2–4 天" };
  }
  return RETAIL_BY_CATEGORY[ingredient.category];
}

/** 本趟采购周期内，该食材计划最后一天用到哪一天。 */
export function ingredientLastUseDate(
  entries: MealEntry[],
  coversFrom: string,
  coversTo: string,
  ingredientId?: string,
): string {
  if (!ingredientId) return coversTo;
  let last: string | undefined;
  for (const e of entries) {
    if (e.kind !== "home" || e.eaten || e.date < coversFrom || e.date > coversTo) continue;
    if (!e.items.some((i) => i.ingredientId === ingredientId)) continue;
    if (!last || e.date > last) last = e.date;
  }
  return last ?? coversTo;
}

export interface PurchaseShelfGuide {
  /** 包装上「到期/最佳食用」至少要是这一天（含）。 */
  minExpiryDate: string;
  /** 从采购日到 minExpiryDate 的天数。 */
  minDaysOnLabel: number;
  retail: RetailShelfHint;
  /** 买回后入库默认保质期说明。 */
  homeDays: number;
  /** 主提示（清单上显示）。 */
  shopLine: string;
  /** 补充一行。 */
  detailLine: string;
  /** 计划用期长于超市常见包装期。 */
  tight: boolean;
}

export function purchaseShelfGuide(input: {
  purchaseDate: string;
  lastUseDate: string;
  ingredient?: Ingredient;
  frozen?: boolean;
}): PurchaseShelfGuide | null {
  const { purchaseDate, lastUseDate, ingredient, frozen } = input;
  if (ingredient?.storage === "room") {
    return {
      minExpiryDate: addDaysKey(purchaseDate, retailShelfHint(ingredient).max),
      minDaysOnLabel: retailShelfHint(ingredient).max,
      retail: retailShelfHint(ingredient),
      homeDays: ingredient.shelfLifeDays,
      shopLine: "常温保存，生产日期尽量新即可",
      detailLine: retailShelfHint(ingredient).blurb,
      tight: false,
    };
  }
  if (!ingredient && diffDays(lastUseDate, purchaseDate) <= 0) return null;

  const minExpiryDate = lastUseDate >= purchaseDate ? lastUseDate : purchaseDate;
  const minDaysOnLabel = Math.max(1, diffDays(minExpiryDate, purchaseDate));
  const retail = retailShelfHint(ingredient);
  const homeDays = ingredient ? (frozen ? usableDays(ingredient) : ingredient.shelfLifeDays) : 7;
  const tight = minDaysOnLabel > retail.max && !frozen;

  const shopLine = tight
    ? `到期至少 ${formatDay(minExpiryDate)}（约 ${minDaysOnLabel} 天），晚于超市常见 ${retail.max} 天，优先冷冻或改买冻品`
    : `买时看包装：到期不早于 ${formatDay(minExpiryDate)}（至少还剩 ${minDaysOnLabel} 天）`;

  const detailLine = [
    retail.blurb,
    ingredient ? `买回入库按 ${homeDays} 天记到期（食材库）` : undefined,
    frozen ? "本行计划放冷冻" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return { minExpiryDate, minDaysOnLabel, retail, homeDays, shopLine, detailLine, tight };
}

/** 无对应食材、只有商品名时的粗估（仍给出到期日）。 */
export function purchaseShelfGuideForManual(purchaseDate: string, coversTo: string): PurchaseShelfGuide {
  const minExpiryDate = coversTo >= purchaseDate ? coversTo : addDaysKey(purchaseDate, 3);
  const minDaysOnLabel = Math.max(1, diffDays(minExpiryDate, purchaseDate));
  const retail = { min: 3, max: 7, blurb: "尽量选日期较新的包装" };
  return {
    minExpiryDate,
    minDaysOnLabel,
    retail,
    homeDays: 7,
    shopLine: `冷藏品建议到期不早于 ${formatDay(minExpiryDate)}（约 ${minDaysOnLabel} 天）`,
    detailLine: retail.blurb,
    tight: false,
  };
}
