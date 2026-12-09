import type { Category, Ingredient, Product, ProductLike, PurchaseUnit } from "@/lib/schema/data";
import { packPurchaseLabel } from "@/lib/product-pack";
import { productBuysByCount, productPieceWeightG, productWholePackOnly } from "@/lib/product-count";
import { formatPackSize } from "@/lib/product-pack";

export type ServeRole = "protein" | "veg" | "staple" | "drink" | "count" | "snack" | "other";
export type ServeUnit = "g" | "ml" | "piece" | "pack";

export interface ServeStyle {
  unit: ServeUnit;
  unitLabel: string;
  role: ServeRole;
  defaultAmount: number;
  chips: number[];
  hint: string;
  toGrams: (amount: number) => number;
  fromGrams: (grams: number) => number;
}

const POUR_UNITS = new Set<PurchaseUnit | string>(["盒", "瓶", "袋"]);
const COUNT_UNITS = new Set<PurchaseUnit | string>(["个", "根", "把"]);

function isPourDrink(name: string, cat?: Category, unit?: string) {
  if (cat === "oil") return true;
  if (/酸奶/.test(name) && !/饮|饮料/.test(name)) return false;
  if (/牛奶|纯奶|豆浆|果汁|饮料|牛乳/.test(name)) return true;
  if (cat === "dairy" && POUR_UNITS.has(unit ?? "")) return true;
  return false;
}

export function serveStyle(product?: ProductLike, ingredient?: Ingredient): ServeStyle {
  const name = `${product?.name ?? ""} ${ingredient?.name ?? ""}`;
  const cat = ingredient?.category;
  const purchaseUnit = ingredient?.purchaseUnit;
  const packG = product?.packG;
  const pour = product?.packUnit === "ml" || isPourDrink(name, cat, purchaseUnit);
  const unitW = ingredient?.unitWeightG || 1;

  const pieceG = product ? productPieceWeightG(product, ingredient) : 0;
  const pieceLabel = product?.countUnit;
  if (product && pieceLabel && pieceG > 0 && (productBuysByCount(product) || product.piecesPerPack)) {
    const perPack = product.piecesPerPack ?? 0;
    const chips = productBuysByCount(product)
      ? [1, 2, 3, 4, 5]
      : [...new Set([1, 2, Math.min(4, perPack), perPack].filter((x) => x > 0 && x <= Math.max(perPack, 4)))];
    const outer = packPurchaseLabel(product);
    const role: ServeRole =
      cat === "fruit" || cat === "grain" ? "snack" : cat === "egg" ? "count" : productBuysByCount(product) ? "snack" : "staple";
    return {
      unit: "piece",
      unitLabel: pieceLabel,
      role,
      defaultAmount: 1,
      chips,
      hint: perPack
        ? `按${pieceLabel}吃。一${outer} ${perPack} ${pieceLabel}，每${pieceLabel}约 ${Math.round(pieceG)} g`
        : `按${pieceLabel}计，每${pieceLabel}约 ${Math.round(pieceG)} g`,
      toGrams: (n) => Math.max(1, Math.round(n * pieceG)),
      fromGrams: (g) => Math.max(1, Math.round(g / pieceG)),
    };
  }

  if (pour) {
    const oil = cat === "oil";
    return {
      unit: "ml",
      unitLabel: "ml",
      role: oil ? "other" : "drink",
      defaultAmount: oil ? 10 : 250,
      chips: oil ? [5, 10, 15, 20] : [100, 200, 250, 330, 500],
      hint: oil ? "按毫升倒，大约 1 ml ≈ 1 g" : "想喝多少毫升就填多少，1 ml ≈ 1 g",
      toGrams: (n) => Math.max(1, Math.round(n)),
      fromGrams: (g) => g,
    };
  }

  if (cat === "egg" || (cat !== "vegetable" && cat !== "leafy" && COUNT_UNITS.has(purchaseUnit ?? "") && unitW >= 25 && unitW <= 400)) {
    const label = purchaseUnit && purchaseUnit !== "g" ? purchaseUnit : "个";
    return {
      unit: "piece",
      unitLabel: label,
      role: "count",
      defaultAmount: 1,
      chips: [1, 2, 3, 4],
      hint: `按${label}计，一个大约 ${unitW} g`,
      toGrams: (n) => Math.max(1, Math.round(n * unitW)),
      fromGrams: (g) => Math.max(1, Math.round(g / unitW)),
    };
  }

  if (cat === "fruit" && COUNT_UNITS.has(purchaseUnit ?? "")) {
    const label = purchaseUnit ?? "个";
    return {
      unit: "piece",
      unitLabel: label,
      role: "snack",
      defaultAmount: 1,
      chips: [1, 2, 3],
      hint: `按${label}计，一个大约 ${unitW} g`,
      toGrams: (n) => Math.max(1, Math.round(n * unitW)),
      fromGrams: (g) => Math.max(1, Math.round(g / unitW)),
    };
  }

  const role: ServeRole =
    cat === "meat" || cat === "seafood" || cat === "bean"
      ? "protein"
      : cat === "vegetable" || cat === "leafy"
        ? "veg"
        : cat === "grain"
          ? "staple"
          : cat === "nut" || cat === "fruit" || cat === "snack"
            ? "snack"
            : cat === "dairy"
              ? "drink"
              : "other";

  if (role === "protein") {
    return {
      unit: "g",
      unitLabel: "g",
      role,
      defaultAmount: 150,
      chips: [50, 100, 150, 200, 250],
      hint: "按要吃的克数。肉类一般再配蔬菜。",
      toGrams: (n) => Math.max(5, Math.round(n)),
      fromGrams: (g) => g,
    };
  }
  if (role === "veg") {
    return {
      unit: "g",
      unitLabel: "g",
      role,
      defaultAmount: 200,
      chips: [80, 150, 200, 300],
      hint: "大概估一把就行。",
      toGrams: (n) => Math.max(5, Math.round(n)),
      fromGrams: (g) => g,
    };
  }
  if (role === "staple") {
    return {
      unit: "g",
      unitLabel: "g",
      role,
      defaultAmount: 75,
      chips: [50, 75, 100, 150],
      hint: "按生重。一碗米饭大约 75–100 g 米。",
      toGrams: (n) => Math.max(5, Math.round(n)),
      fromGrams: (g) => g,
    };
  }

  const unit = product?.packUnit === "ml" ? "ml" : "g";
  const wholePack = productWholePackOnly(product);
  const inner = product?.packUnit === "ml" ? "瓶" : "包";
  const chips = packG
    ? wholePack
      ? [packG]
      : [...new Set([Math.round(packG / 2), packG, packG * 2].filter((x) => x >= 20))]
    : [20, 50, 100, 150];
  const packLabel = product?.packUnit === "ml" ? "一瓶" : "一包";
  const packHint = packG ? `${packLabel} ${formatPackSize(packG, unit)}` : "";
  return {
    unit: "g",
    unitLabel: "g",
    role,
    defaultAmount: packG ? (wholePack ? packG : Math.min(packG, role === "drink" ? packG : 100)) : 50,
    chips,
    hint: packG
      ? wholePack
        ? `${packHint}，一次吃完一整${inner}`
        : `${packHint}，可以吃半${inner}或整${inner}`
      : "按克填写",
    toGrams: (n) => Math.max(1, Math.round(n)),
    fromGrams: (g) => g,
  };
}

export function pairingHints(roles: ServeRole[], mealType: string): string[] {
  const protein = roles.includes("protein");
  const veg = roles.includes("veg");
  const staple = roles.includes("staple");
  const drink = roles.includes("drink");
  const snack = roles.includes("snack");
  const hints: string[] = [];
  if (protein && !veg) hints.push("肉类最好再加一份蔬菜。");
  if (protein && !staple && (mealType === "lunch" || mealType === "dinner")) hints.push("正餐可以再加主食（米、面、馒头）。");
  if (drink && !protein && !veg && (mealType === "lunch" || mealType === "dinner")) hints.push("这顿只有饮料。加餐这样喝没问题，当正餐的话建议再加点东西。");
  if (roles.length === 1 && snack && (mealType === "lunch" || mealType === "dinner")) hints.push("正餐只有水果或零食，营养会偏少。");
  return hints;
}

function formatUnitAmount(amount: number): string {
  const n = Math.max(0, amount);
  if (Math.abs(n - Math.round(n)) < 0.08) return String(Math.round(n));
  return n.toLocaleString("zh-CN", { maximumFractionDigits: 1 });
}

/** 是否用「个、根、盒、ml」等直观单位展示（肉类等仍只显示克数）。 */
export function usesObviousServeUnit(style: ServeStyle): boolean {
  return style.unit === "piece" || style.unit === "ml";
}

export interface MealAmountDisplay {
  /** 鸡蛋 2 个、250 ml 等；克数菜为空。 */
  obvious: string | null;
  grams: string;
}

export function mealAmountDisplay(grams: number, style: ServeStyle): MealAmountDisplay {
  const g = Math.max(0, grams);
  const gramText = `${Math.round(g)} g`;
  if (style.unit === "piece") {
    const amount = formatUnitAmount(style.fromGrams(g));
    return { obvious: `${amount} ${style.unitLabel}`, grams: gramText };
  }
  if (style.unit === "ml") {
    return { obvious: `${Math.round(style.fromGrams(g))} ml`, grams: gramText };
  }
  if (style.unit === "pack") {
    return { obvious: `${formatUnitAmount(style.fromGrams(g))} 包`, grams: gramText };
  }
  return { obvious: null, grams: gramText };
}

/** 单行文案：2 个 · 114 g 或 150 g */
export function formatMealAmountInline(grams: number, style: ServeStyle): string {
  const d = mealAmountDisplay(grams, style);
  return d.obvious ? `${d.obvious} · ${d.grams}` : d.grams;
}

export function amountLabel(grams: number, style: ServeStyle): string {
  const d = mealAmountDisplay(grams, style);
  return d.obvious ?? d.grams;
}
