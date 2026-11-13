import { describe, expect, it } from "vitest";
import { presetIngredients } from "@/data/presets";
import { doseSingleIngredient, perGramNutrients } from "./single-ingredient";

const ingredients = presetIngredients("2026-11-10T00:00:00.000Z");
const egg = ingredients.find((i) => i.presetKey === "egg")!;
const rice = ingredients.find((i) => i.presetKey === "rice")!;

const daily = { kcal: 2400, proteinG: 110, fatG: 75, carbG: 320, fiberG: 30 };
const split = { breakfast: 0.25, lunch: 0.3, snack: 0.15, dinner: 0.3 };

describe("doseSingleIngredient", () => {
  it("eggs are driven by protein; kcal only raises grams when macros leave calories too low", () => {
    const dose = doseSingleIngredient({ ingredient: egg, daily, mealType: "breakfast", mealSplit: split });
    const perG = perGramNutrients(egg);
    const proteinG = (110 * 0.25) / perG.proteinG;
    const carbG = (320 * 0.25) / perG.carbG;
    const kcalG = (2400 * 0.25) / perG.kcal;

    expect(carbG).toBeGreaterThan(800);
    expect(dose.grams).toBeGreaterThanOrEqual(proteinG - egg.unitWeightG);
    expect(dose.grams % egg.unitWeightG).toBe(0);
    expect(dose.grams).toBeLessThanOrEqual(800);

    if (proteinG * perG.kcal < 2400 * 0.25 * 0.85) {
      expect(dose.grams).toBeGreaterThanOrEqual(kcalG - egg.unitWeightG);
    } else {
      expect(dose.grams).toBeLessThanOrEqual(proteinG + egg.unitWeightG);
    }
  });

  it("does not bump grams further when protein already overshoots calories", () => {
    const rich = {
      ...egg,
      edibleRatio: 1,
      purchaseUnit: "g" as const,
      unitWeightG: 1,
      per100g: { kcal: 500, proteinG: 10, fatG: 50, carbG: 0, fiberG: 0 },
    };
    const dose = doseSingleIngredient({ ingredient: rich, daily, mealType: "breakfast", mealSplit: split });
    const perG = perGramNutrients(rich);
    const proteinG = (110 * 0.25) / perG.proteinG;
    const kcalG = (2400 * 0.25) / perG.kcal;
    expect(proteinG * perG.kcal).toBeGreaterThan(2400 * 0.25 * 1.3);
    expect(proteinG).toBeGreaterThan(kcalG);
    expect(Math.abs(dose.grams - proteinG)).toBeLessThan(6);
    expect(dose.warnings.some((w) => w.includes("热量偏高"))).toBe(true);
  });

  it("takes the larger of protein and carb grams when both fit under the cap", () => {
    const dose = doseSingleIngredient({ ingredient: rice, daily, mealType: "lunch", mealSplit: split });
    const perG = perGramNutrients(rice);
    const proteinNeed = (110 * 0.3) / perG.proteinG;
    const carbNeed = (320 * 0.3) / perG.carbG;
    expect(Math.max(proteinNeed, carbNeed)).toBeLessThan(800);
    expect(dose.grams).toBeGreaterThanOrEqual(Math.max(proteinNeed, carbNeed) - 5);
  });
});
