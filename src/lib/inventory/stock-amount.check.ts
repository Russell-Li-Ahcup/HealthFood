import { EPOCH, type Ingredient, type Product } from "@/lib/schema/data";
import {
  applyParsedStockAmount,
  availableStockUnits,
  defaultStockAmount,
  fromStockGrams,
  parseStockQuery,
  preferredStockUnit,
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

const egg: Ingredient = { ...chicken, id: "egg", name: "鸡蛋", category: "egg", purchaseUnit: "个", unitWeightG: 57, shelfLifeDays: 30, freezable: false };
const milk: Ingredient = { ...chicken, id: "milk", name: "纯牛奶", category: "dairy", purchaseUnit: "盒", unitWeightG: 1000, shelfLifeDays: 7, freezable: false };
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

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(JSON.stringify(availableStockUnits(chickenPack, chicken)) === JSON.stringify(["g", "kg", "pack"]), "chicken units");
assert(preferredStockUnit(chickenPack, chicken) === "pack", "pref pack");
assert(toStockGrams(2, "pack", chickenPack, chicken) === 800, "2 pack");
assert(toStockGrams(1.5, "kg", chickenPack, chicken) === 1500, "1.5kg");
assert(fromStockGrams(800, "pack", chickenPack, chicken) === 2, "from pack");
assert(preferredStockUnit(chickenPack, chicken, 1500) === "kg", "pref kg");
assert(JSON.stringify(availableStockUnits(undefined, egg)) === JSON.stringify(["g", "kg", "piece"]), "egg units");
assert(toStockGrams(6, "piece", undefined, egg) === 342, "6 eggs");
assert(JSON.stringify(availableStockUnits(milkBottle, milk)) === JSON.stringify(["ml", "l", "pack"]), "milk units");
assert(defaultStockAmount("g", undefined, chicken) === 500, "default 500");
assert(applyParsedStockAmount(parseStockQuery("鸡胸 2瓶"), undefined, chicken) === undefined, "no convert");
assert(applyParsedStockAmount(parseStockQuery("牛奶 500g"), milkBottle, milk)?.amount === 0.5, "500g milk");
console.log("stock-amount.check passed");
