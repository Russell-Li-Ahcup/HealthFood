import type { Ingredient, Product, ProductCountUnit, PurchaseUnit } from "@/lib/schema/data";
import { formatPackSize, packPurchaseLabel, productPackUnit } from "@/lib/product-pack";

export function inferCountUnit(name: string, ingredient?: Ingredient): ProductCountUnit | undefined {
  if (/香蕉/.test(name)) return "根";
  if (/面包|吐司|馒头片|面片/.test(name)) return "片";
  if (ingredient?.purchaseUnit === "根") return "根";
  if (ingredient?.purchaseUnit === "把") return "把";
  if (ingredient?.purchaseUnit === "个") return "个";
  return undefined;
}

const WHOLE_PACK_NAME = /布丁|pudding|酸奶杯|杯装|即食杯|protein\s*pudding|高蛋白.*布丁/i;

export function inferPortionStyle(name: string, product?: Pick<Product, "buyMode" | "piecesPerPack">): Product["portionStyle"] {
  if (product?.buyMode === "count" || product?.piecesPerPack) return "portionable";
  if (WHOLE_PACK_NAME.test(name)) return "whole_pack";
  return "portionable";
}

export function productWholePackOnly(product?: Pick<Product, "portionStyle" | "buyMode" | "piecesPerPack">): boolean {
  if (!product || product.buyMode === "count" || product.piecesPerPack) return false;
  return product.portionStyle === "whole_pack";
}

export function portionStyleLabel(product?: Pick<Product, "portionStyle" | "buyMode" | "piecesPerPack">): string | undefined {
  if (!product || product.buyMode === "count") return undefined;
  if (product.piecesPerPack) return "按片/个分吃";
  return productWholePackOnly(product) ? "只能整包吃" : "可分量吃";
}

export function inferBuyMode(name: string, ingredient?: Ingredient): Product["buyMode"] {
  if (/香蕉|苹果|梨|橙|柚|芒果|火龙果/.test(name) && !/干|冻|汁/.test(name)) return "count";
  if (ingredient?.purchaseUnit === "根" || ingredient?.purchaseUnit === "个") return "count";
  return "pack";
}

export function inferPiecesPerPack(name: string): number | undefined {
  const m = name.match(/(\d+)\s*片/);
  if (m) return Number(m[1]);
  if (/黄油面包|吐司片|厚切/.test(name)) return 10;
  return undefined;
}

export function defaultCountWeightG(unit: Product["countUnit"], ingredient?: Ingredient): number | undefined {
  if (ingredient && ingredient.purchaseUnit === unit && ingredient.unitWeightG > 1) return ingredient.unitWeightG;
  if (unit === "根") return 120;
  if (unit === "个") return 80;
  if (unit === "片") return 35;
  if (unit === "把") return 150;
  return undefined;
}

export function productPieceWeightG(product: Pick<Product, "countWeightG" | "packG" | "piecesPerPack">, ingredient?: Ingredient): number {
  if (product.countWeightG && product.countWeightG > 0) return product.countWeightG;
  if (product.packG && product.piecesPerPack && product.piecesPerPack > 0) return product.packG / product.piecesPerPack;
  if (ingredient?.unitWeightG && ingredient.unitWeightG > 0) return ingredient.unitWeightG;
  return 1;
}

export function productBuysByCount(product: Pick<Product, "buyMode" | "countUnit" | "countWeightG">): boolean {
  return product.buyMode === "count" && Boolean(product.countUnit && product.countWeightG);
}

export function productHasPieceUnit(product: Pick<Product, "countUnit" | "piecesPerPack" | "countWeightG" | "packG">): boolean {
  return Boolean(product.countUnit && productPieceWeightG(product) > 0);
}

/** 清单上加减时的单位文案。 */
export function buyQtyUnitLabel(product?: Pick<Product, "buyMode" | "countUnit" | "packPurchaseUnit" | "packUnit" | "name">): string {
  if (product && productBuysByCount(product)) return product.countUnit!;
  return packPurchaseLabel(product);
}

export function shoppingBuyUnit(product: Product, ingredient?: Ingredient): PurchaseUnit {
  if (productBuysByCount(product)) return product.countUnit!;
  const label = packPurchaseLabel(product);
  if (label === "件") return "个";
  return (["包", "袋", "瓶", "盒", "根", "个", "片", "把", "g"] as const).includes(label as PurchaseUnit) ? (label as PurchaseUnit) : "包";
}

export function gramsPerBuyQty(product: Product, ingredient?: Ingredient): number {
  if (productBuysByCount(product)) return product.countWeightG!;
  if (product.packG && product.packG > 0) return product.packG;
  if (ingredient && ingredient.purchaseUnit !== "g") return ingredient.unitWeightG || 1;
  return 0;
}

export function buyGForQty(product: Product, buyQty: number, ingredient?: Ingredient): number {
  return Math.max(0, Math.round(buyQty * gramsPerBuyQty(product, ingredient)));
}

export function suggestBuyQtyForNeedG(product: Product, needG: number, ingredient?: Ingredient): number {
  const per = gramsPerBuyQty(product, ingredient);
  if (per <= 0) return 1;
  return Math.max(1, Math.ceil(Math.max(needG, 1) / per));
}

export function qtyTextLine(
  buyQty: number,
  product: Product | undefined,
  packG: number | undefined,
  buyG: number | undefined,
  ing?: Map<string, Ingredient>,
): string {
  const ingredient = product?.ingredientId && ing ? ing.get(product.ingredientId) : undefined;
  if (product && productBuysByCount(product)) {
    return `${buyQty} ${product.countUnit}${buyG && buyG > 0 ? ` · 约 ${buyG}g` : ""}`;
  }
  if (!packG) return `${buyQty} 件`;
  const unit = product ? productPackUnit(product, ingredient) : "g";
  const outer = packPurchaseLabel(product);
  if (product?.piecesPerPack && product.countUnit) {
    return `${buyQty} ${outer} × ${product.piecesPerPack} ${product.countUnit}（${formatPackSize(packG, unit)}）`;
  }
  return `${buyQty} ${outer} × ${formatPackSize(packG, unit)}`;
}
