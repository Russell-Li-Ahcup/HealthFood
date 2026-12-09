import { describe, expect, it } from "vitest";
import { EPOCH, type Ingredient, type Product } from "@/lib/schema/data";
import {
  applyParsedStockAmount,
  availableStockUnits,
  defaultStockAmount,
  fromStockGrams,
  parseStockQuery,
  preferredStockUnit,
  stockConvertHint,
  toStockGrams,
} from "./stock-amount";

const chicken: Ingredient = {
  id: "chicken",
  updatedAt: EPOCH,
  name: "鸡胸肉",
  category: "meat",
  per100g: { kcal: 110, proteinG: 23, fatG: 1.2, carbG: 0, fiberG: 0 },
  edibleRatio: 1,
  purchaseUnit: "g",
  unitWeightG: 1,
  minPurchaseG: 0,
  storage: "fridge",
  shelfLifeDays: 2,
  freezable: true,
};

const egg: Ingredient = {
  ...chicken,
  id: "egg",
  name: "鸡蛋",
  category: "egg",
  purchaseUnit: "个",
  unitWeightG: 57,
  storage: "fridge",
  shelfLifeDays: 30,
  freezable: false,
};

const milk: Ingredient = {
  ...chicken,
  id: "milk",
  name: "纯牛奶",
  category: "dairy",
  purchaseUnit: "盒",
  unitWeightG: 1000,
  storage: "fridge",
  shelfLifeDays: 7,
  freezable: false,
};

const chickenPack: Product = {
  id: "p-chicken",
  updatedAt: EPOCH,
  name: "冷冻鸡胸 400g",
  ingredientId: chicken.id,
  packG: 400,
  packUnit: "g",
  packPurchaseUnit: "包",
  buyMode: "pack",
  repeat: true,
  boughtCount: 0,
  imageRev: 0,
};

const milkBottle: Product = {
  id: "p-milk",
  updatedAt: EPOCH,
  name: "全脂牛奶",
  ingredientId: milk.id,
  packG: 1000,
  packUnit: "ml",
  packPurchaseUnit: "瓶",
  buyMode: "pack",
  repeat: true,
  boughtCount: 0,
  imageRev: 0,
};

const banana: Product = {
  id: "p-banana",
  updatedAt: EPOCH,
  name: "香蕉",
  ingredientId: "fruit",
  buyMode: "count",
  countUnit: "根",
  countWeightG: 120,
  packG: 120,
  packUnit: "g",
  repeat: true,
  boughtCount: 0,
  imageRev: 0,
};

describe("stock units", () => {
  it("lets packed chicken be added by pack, kg or g", () => {
    expect(availableStockUnits(chickenPack, chicken)).toEqual(["g", "kg", "pack"]);
    expect(preferredStockUnit(chickenPack, chicken)).toBe("pack");
    expect(toStockGrams(2, "pack", chickenPack, chicken)).toBe(800);
    expect(toStockGrams(1.5, "kg", chickenPack, chicken)).toBe(1500);
    expect(fromStockGrams(800, "pack", chickenPack, chicken)).toBe(2);
  });

  it("prefers kg when editing a bulk lot that is not whole packs", () => {
    expect(preferredStockUnit(chickenPack, chicken, 1500)).toBe("kg");
    expect(preferredStockUnit(chickenPack, chicken, 800)).toBe("pack");
  });

  it("counts eggs by piece and still allows grams", () => {
    expect(availableStockUnits(undefined, egg)).toEqual(["g", "kg", "piece"]);
    expect(preferredStockUnit(undefined, egg)).toBe("piece");
    expect(toStockGrams(6, "piece", undefined, egg)).toBe(342);
    expect(fromStockGrams(342, "piece", undefined, egg)).toBe(6);
  });

  it("pours milk in bottles, ml and litres", () => {
    expect(availableStockUnits(milkBottle, milk)).toEqual(["ml", "l", "pack"]);
    expect(preferredStockUnit(milkBottle, milk)).toBe("pack");
    expect(toStockGrams(2, "pack", milkBottle, milk)).toBe(2000);
    expect(toStockGrams(1, "l", milkBottle, milk)).toBe(1000);
    expect(stockConvertHint(2, "pack", milkBottle, milk)).toContain("2000 ml");
  });

  it("defaults loose meat to grams and 500 g", () => {
    expect(preferredStockUnit(undefined, chicken)).toBe("g");
    expect(defaultStockAmount("g", undefined, chicken)).toBe(500);
  });
});

describe("parseStockQuery", () => {
  it("splits name from trailing amount and unit", () => {
    expect(parseStockQuery("鸡胸 1.5kg")).toEqual({ nameQuery: "鸡胸", amount: 1.5, unit: "kg", unitToken: "kg" });
    expect(parseStockQuery("牛奶 2瓶")).toEqual({ nameQuery: "牛奶", amount: 2, unit: "pack", unitToken: "瓶" });
    expect(parseStockQuery("鸡蛋6个")).toEqual({ nameQuery: "鸡蛋", amount: 6, unit: "piece", unitToken: "个" });
    expect(parseStockQuery("500g")).toEqual({ nameQuery: "", amount: 500, unit: "g", unitToken: "g" });
  });

  it("falls back when the parsed unit cannot convert", () => {
    const parsed = parseStockQuery("鸡胸 2瓶");
    expect(applyParsedStockAmount(parsed, undefined, chicken)).toBeUndefined();
  });

  it("keeps grams when that unit is available", () => {
    const parsed = parseStockQuery("鸡胸 800g");
    expect(applyParsedStockAmount(parsed, chickenPack, chicken)).toEqual({ amount: 800, unit: "g" });
  });

  it("maps 瓶 onto the product pack unit", () => {
    const parsed = parseStockQuery("鸡胸 2瓶");
    expect(applyParsedStockAmount(parsed, chickenPack, chicken)).toEqual({ amount: 2, unit: "pack" });
  });

  it("converts grams into bottles when milk has no g unit", () => {
    const parsed = parseStockQuery("牛奶 500g");
    expect(applyParsedStockAmount(parsed, milkBottle, milk)).toEqual({ amount: 0.5, unit: "pack" });
  });

  it("counts bananas by 根", () => {
    expect(preferredStockUnit(banana, undefined)).toBe("piece");
    const parsed = parseStockQuery("香蕉 3根");
    expect(applyParsedStockAmount(parsed, banana, undefined)).toEqual({ amount: 3, unit: "piece" });
  });
});
