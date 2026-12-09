import { applyProductImageChange } from "@/lib/product-image";
import {
  defaultCountWeightG,
  inferBuyMode,
  inferCountUnit,
  inferPiecesPerPack,
  inferPortionStyle,
} from "@/lib/product-count";
import { defaultPackAmount, inferPackUnit } from "@/lib/product-pack";
import { packProductPhotos } from "@/lib/product-photos";
import { generateId, type Ingredient, type Product } from "@/lib/schema/data";

export function normalizeProductName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function findProductByName(products: Product[], name: string): Product | undefined {
  const n = normalizeProductName(name);
  if (!n) return undefined;
  return products.find((p) => normalizeProductName(p.name) === n);
}

export function searchProducts(products: Product[], query: string): Product[] {
  const n = normalizeProductName(query);
  const sorted = sortCatalog(products);
  if (!n) return sorted;
  return sorted.filter((p) => {
    const hay = `${normalizeProductName(p.name)} ${normalizeProductName(p.store ?? "")}`;
    return hay.includes(n);
  });
}

export function searchIngredients(ingredients: Ingredient[], query: string): Ingredient[] {
  const n = normalizeProductName(query);
  const sorted = [...ingredients].sort((a, b) => a.name.localeCompare(b.name, "zh"));
  if (!n) return sorted;
  return sorted.filter((i) => normalizeProductName(i.name).includes(n) || normalizeProductName(i.category).includes(n));
}

/** 输入新名字时建一条简略商品档案，细节可稍后补全。 */
export function draftProductFromName(name: string, image?: string): Omit<Product, "updatedAt"> {
  const packed = image ? packProductPhotos([{ role: "brand", dataUrl: image }]) : {};
  const unit = inferPackUnit(name);
  const buyMode = inferBuyMode(name);
  const countUnit = inferCountUnit(name);
  const countWeightG = countUnit ? defaultCountWeightG(countUnit) : undefined;
  const piecesPerPack = buyMode === "pack" ? inferPiecesPerPack(name) : undefined;
  const portionStyle = inferPortionStyle(name, { buyMode, piecesPerPack });
  return {
    id: generateId(),
    name: name.trim(),
    ...packed,
    packUnit: buyMode === "count" ? "g" : unit,
    packPurchaseUnit: unit === "ml" ? "瓶" : "包",
    packG: buyMode === "count" ? countWeightG : defaultPackAmount(unit),
    buyMode,
    countUnit: countUnit ?? (piecesPerPack ? "片" : undefined),
    countWeightG: buyMode === "count" ? countWeightG : undefined,
    piecesPerPack,
    portionStyle: piecesPerPack ? "portionable" : portionStyle,
    repeat: true,
    boughtCount: 0,
    imageRev: 0,
  };
}

/** 最近买过的排最前，方便下次直接翻出来。 */
export function sortCatalog(products: Product[]): Product[] {
  return [...products].sort((a, b) => {
    const bought = (b.lastBoughtAt ?? "").localeCompare(a.lastBoughtAt ?? "");
    if (bought !== 0) return bought;
    const count = (b.boughtCount ?? 0) - (a.boughtCount ?? 0);
    if (count !== 0) return count;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/** 同名商品沿用已有档案，不重复建一条。 */
export function reuseProduct(products: Product[], incoming: Omit<Product, "updatedAt">): Omit<Product, "updatedAt"> {
  const existing = products.find((p) => p.id === incoming.id) ?? findProductByName(products, incoming.name);
  if (!existing) return incoming;
  const merged = {
    ...existing,
    ...incoming,
    id: existing.id,
    lastBoughtAt: existing.lastBoughtAt,
    boughtCount: existing.boughtCount,
    image: incoming.image ?? existing.image,
    productPhotos: incoming.productPhotos?.length ? incoming.productPhotos : existing.productPhotos,
  };
  return applyProductImageChange(existing, merged);
}
