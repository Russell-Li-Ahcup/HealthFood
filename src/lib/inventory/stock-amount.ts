import type { Ingredient, ProductLike, PurchaseUnit } from "@/lib/schema/data";
import { isLiquidProduct, packPurchaseLabel } from "@/lib/product-pack";
import { productBuysByCount, productPieceWeightG } from "@/lib/product-count";

export type StockUnit = "g" | "kg" | "ml" | "l" | "pack" | "piece";

const PACK_PURCHASE = new Set<PurchaseUnit | string>(["包", "袋", "瓶", "盒"]);
const PIECE_PURCHASE = new Set<PurchaseUnit | string>(["个", "根", "片", "把"]);

const UNIT_TOKEN: Record<string, StockUnit> = {
  g: "g",
  克: "g",
  kg: "kg",
  千克: "kg",
  公斤: "kg",
  ml: "ml",
  毫升: "ml",
  l: "l",
  升: "l",
  包: "pack",
  袋: "pack",
  瓶: "pack",
  盒: "pack",
  个: "piece",
  根: "piece",
  片: "piece",
  把: "piece",
};

const QUERY_TAIL = /(\d+(?:\.\d+)?)\s*(kg|千克|公斤|g|克|ml|毫升|l|升|包|袋|瓶|盒|个|根|片|把)\s*$/i;

export interface StockAmountStyle {
  units: StockUnit[];
  defaultUnit: StockUnit;
  defaultAmount: number;
}

export interface ParsedStockQuery {
  nameQuery: string;
  amount?: number;
  unit?: StockUnit;
  unitToken?: string;
}

export function packGrams(product?: ProductLike, ingredient?: Ingredient): number {
  if (product?.packG && product.packG > 0) return product.packG;
  if (ingredient && PACK_PURCHASE.has(ingredient.purchaseUnit) && ingredient.unitWeightG > 1) return ingredient.unitWeightG;
  return 0;
}

export function pieceGrams(product?: ProductLike, ingredient?: Ingredient): number {
  if (product) {
    const g = productPieceWeightG(product, ingredient);
    if (g > 1 && (productBuysByCount(product) || product.countUnit || product.piecesPerPack)) return g;
  }
  if (ingredient && PIECE_PURCHASE.has(ingredient.purchaseUnit) && ingredient.unitWeightG > 1) return ingredient.unitWeightG;
  return 0;
}

export function isStockLiquid(product?: ProductLike, ingredient?: Ingredient): boolean {
  if (product) return isLiquidProduct(product, ingredient);
  if (!ingredient) return false;
  return isLiquidProduct({ name: ingredient.name, packUnit: undefined, ingredientId: ingredient.id }, ingredient);
}

export function gramsPerStockUnit(unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): number {
  if (unit === "g" || unit === "ml") return 1;
  if (unit === "kg" || unit === "l") return 1000;
  if (unit === "pack") return packGrams(product, ingredient);
  if (unit === "piece") return pieceGrams(product, ingredient);
  return 0;
}

export function availableStockUnits(product?: ProductLike, ingredient?: Ingredient): StockUnit[] {
  const liquid = isStockLiquid(product, ingredient);
  const units: StockUnit[] = liquid ? ["ml", "l"] : ["g", "kg"];
  if (packGrams(product, ingredient) > 0) units.push("pack");
  if (pieceGrams(product, ingredient) > 0) units.push("piece");
  return units;
}

export function stockUnitLabel(unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): string {
  if (unit === "g") return "g";
  if (unit === "kg") return "kg";
  if (unit === "ml") return "ml";
  if (unit === "l") return "L";
  if (unit === "pack") {
    if (product) return packPurchaseLabel(product);
    if (ingredient && PACK_PURCHASE.has(ingredient.purchaseUnit)) return ingredient.purchaseUnit;
    return isStockLiquid(product, ingredient) ? "瓶" : "包";
  }
  if (product?.countUnit) return product.countUnit;
  if (ingredient && PIECE_PURCHASE.has(ingredient.purchaseUnit)) return ingredient.purchaseUnit;
  return "个";
}

export function stockUnitChips(unit: StockUnit): number[] {
  if (unit === "pack" || unit === "piece") return [1, 2, 3, 4];
  if (unit === "kg" || unit === "l") return [0.5, 1, 1.5, 2];
  return [100, 250, 500, 1000];
}

export function stockStepAmount(unit: StockUnit): number {
  if (unit === "pack" || unit === "piece") return 1;
  if (unit === "kg" || unit === "l") return 0.1;
  return 50;
}

function nearlyInt(n: number): boolean {
  return Math.abs(n - Math.round(n)) < 0.04;
}

export function preferredStockUnit(product?: ProductLike, ingredient?: Ingredient, quantityG?: number): StockUnit {
  const units = availableStockUnits(product, ingredient);
  const pick = (u: StockUnit) => (units.includes(u) ? u : units[0] ?? "g");

  if (quantityG !== undefined && quantityG > 0) {
    const packG = packGrams(product, ingredient);
    if (packG > 0 && units.includes("pack")) {
      const packs = quantityG / packG;
      if (packs >= 0.5 && nearlyInt(packs)) return "pack";
    }
    const pieceG = pieceGrams(product, ingredient);
    if (pieceG > 0 && units.includes("piece")) {
      const pieces = quantityG / pieceG;
      if (pieces >= 0.5 && nearlyInt(pieces)) return "piece";
    }
    if (quantityG >= 1000 && units.includes("kg")) return "kg";
    if (quantityG >= 1000 && units.includes("l")) return "l";
  }

  if (product && productBuysByCount(product) && units.includes("piece")) return pick("piece");
  if (packGrams(product, ingredient) > 0 && units.includes("pack")) return pick("pack");
  if (units.includes("piece") && !units.includes("pack")) return pick("piece");
  if (isStockLiquid(product, ingredient)) return pick("ml");
  return pick("g");
}

export function toStockGrams(amount: number, unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): number {
  const per = gramsPerStockUnit(unit, product, ingredient);
  if (per <= 0 || !Number.isFinite(amount) || amount <= 0) return 0;
  return Math.max(1, Math.round(amount * per));
}

export function fromStockGrams(grams: number, unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): number {
  const per = gramsPerStockUnit(unit, product, ingredient);
  if (per <= 0) return 0;
  const n = Math.max(0, grams) / per;
  if (unit === "pack" || unit === "piece") {
    const rounded = Math.round(n * 10) / 10;
    return nearlyInt(rounded) ? Math.round(rounded) : rounded;
  }
  if (unit === "kg" || unit === "l") return Math.round(n * 1000) / 1000;
  return Math.round(n);
}

export function defaultStockAmount(unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): number {
  if (unit === "pack" || unit === "piece") return 1;
  if (unit === "kg" || unit === "l") {
    const packG = packGrams(product, ingredient);
    if (packG >= 1000) return 1;
    return 0.5;
  }
  const packG = packGrams(product, ingredient);
  if (packG > 0) return packG;
  if (unit === "ml") return 250;
  return 500;
}

export function stockAmountStyle(product?: ProductLike, ingredient?: Ingredient, quantityG?: number): StockAmountStyle {
  const units = availableStockUnits(product, ingredient);
  const defaultUnit = preferredStockUnit(product, ingredient, quantityG);
  const defaultAmount =
    quantityG !== undefined && quantityG > 0
      ? fromStockGrams(quantityG, defaultUnit, product, ingredient)
      : defaultStockAmount(defaultUnit, product, ingredient);
  return { units, defaultUnit, defaultAmount };
}

function fmtNum(n: number): string {
  if (Math.abs(n - Math.round(n)) < 0.04) return String(Math.round(n));
  return n.toLocaleString("zh-CN", { maximumFractionDigits: n >= 10 ? 1 : 2 });
}

export function stockConvertHint(amount: number, unit: StockUnit, product?: ProductLike, ingredient?: Ingredient): string {
  const grams = toStockGrams(amount, unit, product, ingredient);
  if (grams <= 0) return "填入库数量，可随时换单位";
  const units = availableStockUnits(product, ingredient);
  const parts: string[] = [];
  const mass = isStockLiquid(product, ingredient) ? `${fmtNum(grams)} ml` : grams >= 1000 ? `${fmtNum(grams / 1000)} kg` : `${fmtNum(grams)} g`;
  if (unit !== "g" && unit !== "kg" && unit !== "ml" && unit !== "l") parts.push(mass);
  else if (unit === "kg" || unit === "l") parts.push(`${fmtNum(grams)} ${isStockLiquid(product, ingredient) ? "ml" : "g"}`);
  const packG = packGrams(product, ingredient);
  if (packG > 0 && unit !== "pack" && units.includes("pack")) {
    parts.push(`${fmtNum(grams / packG)} ${stockUnitLabel("pack", product, ingredient)}`);
  }
  const pieceG = pieceGrams(product, ingredient);
  if (pieceG > 0 && unit !== "piece" && units.includes("piece")) {
    parts.push(`${fmtNum(grams / pieceG)} ${stockUnitLabel("piece", product, ingredient)}`);
  }
  if (parts.length === 0) return `${fmtNum(amount)} ${stockUnitLabel(unit, product, ingredient)}`;
  return `${fmtNum(amount)} ${stockUnitLabel(unit, product, ingredient)} ≈ ${parts.join(" · ")}`;
}

export function parseStockQuery(raw: string): ParsedStockQuery {
  const text = raw.trim();
  if (!text) return { nameQuery: "" };
  const m = text.match(QUERY_TAIL);
  if (!m) return { nameQuery: text };
  const token = m[2];
  const unit = UNIT_TOKEN[token.toLowerCase()] ?? UNIT_TOKEN[token];
  if (!unit) return { nameQuery: text };
  const amount = Number(m[1]);
  if (!Number.isFinite(amount) || amount <= 0) return { nameQuery: text };
  const nameQuery = text.slice(0, m.index).trim();
  return { nameQuery, amount, unit, unitToken: token };
}

export function applyParsedStockAmount(
  parsed: ParsedStockQuery,
  product?: ProductLike,
  ingredient?: Ingredient,
): { amount: number; unit: StockUnit } | undefined {
  if (parsed.amount === undefined || parsed.unit === undefined) return undefined;
  const units = availableStockUnits(product, ingredient);
  if (units.includes(parsed.unit) && gramsPerStockUnit(parsed.unit, product, ingredient) > 0) {
    return { amount: parsed.amount, unit: parsed.unit };
  }
  const grams = toStockGrams(parsed.amount, parsed.unit, product, ingredient);
  if (grams <= 0) return undefined;
  const unit = preferredStockUnit(product, ingredient, grams);
  return { amount: fromStockGrams(grams, unit, product, ingredient), unit };
}
