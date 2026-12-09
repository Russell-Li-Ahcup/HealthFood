import { serveStyle } from "@/lib/food/serve";
import { productBuysByCount, productPieceWeightG } from "@/lib/product-count";
import { packGrams, stockUnitLabel } from "@/lib/inventory/stock-amount";
import type { Ingredient, InventoryItem, Product } from "@/lib/schema/data";

export function inventoryIngredientId(item: InventoryItem, products: Map<string, Product>): string | undefined {
  return item.ingredientId || (item.productId ? products.get(item.productId)?.ingredientId : undefined);
}

export function stockName(item: Pick<InventoryItem, "productId" | "ingredientId">, products: Map<string, Product>, ingredients: Map<string, Ingredient>): string {
  return (item.productId ? products.get(item.productId)?.name : undefined) ?? (item.ingredientId ? ingredients.get(item.ingredientId)?.name : undefined) ?? "商品";
}

export function stockQtyText(quantityG: number, product?: Product, ingredient?: Ingredient): string {
  const n = Math.max(0, quantityG);
  const fmt = (v: number, d = 0) => v.toLocaleString("zh-CN", { maximumFractionDigits: d });
  const grams = n >= 1000 ? `${fmt(n / 1000, 2)} kg` : `${fmt(n)} g`;
  const style = serveStyle(product, ingredient);
  if (style.unit === "piece") return `${fmt(style.fromGrams(n), 1)} ${style.unitLabel}`;
  if (product?.countUnit) {
    const pieceG = productPieceWeightG(product, ingredient);
    if (pieceG > 0) {
      const pieces = n / pieceG;
      if (pieces >= 0.35) return `${fmt(pieces, 1)} ${product.countUnit} · ${grams}`;
    }
  }
  const packG = packGrams(product, ingredient);
  if (packG && packG > 0 && !(product && productBuysByCount(product))) {
    const packs = n / packG;
    if (packs >= 0.15) {
      const label = stockUnitLabel("pack", product, ingredient);
      if (style.unit === "ml") return `${fmt(packs, 1)} ${label} · ${fmt(n)} ml`;
      return `${fmt(packs, 1)} ${label} · ${grams}`;
    }
  }
  if (style.unit === "ml") return `${fmt(n)} ml`;
  return grams;
}
