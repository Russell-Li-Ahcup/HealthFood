import { describe, expect, it } from "vitest";
import { dailyFiberTargetG, effectiveFiberStyle, isHeavyVegetable } from "./fiber";

describe("fiber", () => {
  it("defaults gain to low fiber", () => {
    expect(effectiveFiberStyle({ mode: "gain" })).toBe("low");
    expect(dailyFiberTargetG(2500, "low")).toBe(20);
    expect(dailyFiberTargetG(2500, "standard")).toBe(35);
  });

  it("keeps tomato light but marks leafy heavy", () => {
    expect(isHeavyVegetable({ name: "番茄", category: "vegetable" })).toBe(false);
    expect(isHeavyVegetable({ name: "菠菜", category: "leafy" })).toBe(true);
  });
});
