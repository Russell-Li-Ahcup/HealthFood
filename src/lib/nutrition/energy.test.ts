import { describe, expect, it } from "vitest";
import { kjToKcal, kcalToKj } from "./energy";

describe("energy units", () => {
  it("converts kJ to kcal for nutrition labels", () => {
    expect(kjToKcal(418.4)).toBe(100);
    expect(kcalToKj(100)).toBe(418);
  });
});
