import type { Ingredient, Product } from "@/lib/schema/data";

export type PackUnit = "g" | "ml";

const DRINK_PATTERN = /牛奶|纯奶|牛乳|豆浆|果汁|饮料|茶饮|矿泉水|苏打|可乐|椰汁|乳酸|咖啡液|啤酒/i;

export function inferPackUnit(name: string, ingredient?: Ingredient): PackUnit {
  if (ingredient?.category === "dairy" && ["盒", "瓶", "袋"].includes(ingredient.purchaseUnit)) return "ml";
  if (ingredient?.category === "oil") return "ml";
  if (DRINK_PATTERN.test(name)) return "ml";
  return "g";
}

export function defaultPackAmount(unit: PackUnit): number {
  return unit === "ml" ? 1000 : 400;
}

export function productPackUnit(p: Pick<Product, "packUnit" | "name" | "ingredientId">, ingredient?: Ingredient): PackUnit {
  return p.packUnit ?? inferPackUnit(p.name, ingredient);
}

export function formatPackSize(amount: number | undefined, unit: PackUnit): string {
  if (amount === undefined || amount <= 0) return "";
  if (unit === "ml") {
    if (amount >= 1000) return `${amount % 1000 === 0 ? amount / 1000 : (amount / 1000).toFixed(2)} L`;
    return `${amount} ml`;
  }
  if (amount >= 1000) return `${(amount / 1000).toFixed(2)} kg`;
  return `${amount} g`;
}

export function packPurchaseLabel(product?: Pick<Product, "name" | "packUnit" | "packPurchaseUnit">): string {
  if (product?.packPurchaseUnit) return product.packPurchaseUnit;
  if (product?.packUnit === "ml") return /盒|利乐/.test(product.name) ? "盒" : "瓶";
  return "包";
}

export function isLiquidProduct(p: Pick<Product, "name" | "packUnit" | "ingredientId">, ingredient?: Ingredient): boolean {
  return productPackUnit(p, ingredient) === "ml";
}
