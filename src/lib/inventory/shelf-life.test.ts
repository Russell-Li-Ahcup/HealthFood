import { describe, expect, it } from "vitest";
import type { Ingredient } from "@/lib/schema/data";
import { defaultShelfLifeDays, resolveShelfLifeDays } from "./shelf-life";

const chicken: Ingredient = {
  id: "chicken",
  updatedAt: "",
  name: "鸡胸肉",
  category: "meat",
  per100g: { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fiberG: 0 },
  storage: "fridge",
  shelfLifeDays: 2,
  freezable: true,
  frozenShelfLifeDays: 90,
  purchaseUnit: "g",
  unitWeightG: 1,
  minPurchaseG: 0,
};

const shrimp: Ingredient = {
  ...chicken,
  id: "shrimp",
  name: "虾",
  category: "seafood",
  shelfLifeDays: 1,
};

const egg: Ingredient = {
  ...chicken,
  id: "egg",
  name: "鸡蛋",
  category: "egg",
  shelfLifeDays: 30,
  freezable: false,
};

describe("resolveShelfLifeDays", () => {
  it("meat default without user input", () => {
    const r = resolveShelfLifeDays({ ingredient: chicken, storage: "fridge" });
    expect(r.days).toBe(2);
    expect(r.usedDefault).toBe(true);
    expect(r.warnings).toHaveLength(0);
  });

  it("seafood user too long warns", () => {
    const r = resolveShelfLifeDays({ ingredient: shrimp, storage: "fridge", userDays: 5 });
    expect(r.days).toBe(5);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("egg without user uses preset 30", () => {
    const r = resolveShelfLifeDays({ ingredient: egg, storage: "fridge" });
    expect(r.days).toBe(30);
    expect(r.usedDefault).toBe(true);
  });

  it("egg user 10 within band no warning", () => {
    const r = resolveShelfLifeDays({ ingredient: egg, storage: "fridge", userDays: 10 });
    expect(r.days).toBe(10);
    expect(r.warnings).toHaveLength(0);
  });

  it("egg user 60 soft warn", () => {
    const r = resolveShelfLifeDays({ ingredient: egg, storage: "fridge", userDays: 60 });
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("freezer uses frozen days", () => {
    expect(defaultShelfLifeDays(chicken, "freezer")).toBe(90);
  });
});