import { describe, expect, it } from "vitest";
import { addDaysKey } from "@/lib/dates";
import { presetIngredients } from "@/data/presets";
import { resolveShelfLifeDays } from "./shelf-life";

/** completeTrip 建批：到期日 = purchasedAt + resolve(...).days */
describe("completeTrip shelf life", () => {
  it("uses custom shelfLifeDays when provided", () => {
    const chicken = presetIngredients("").find((i) => i.id === "p-chicken_breast")!;
    const purchasedAt = "2026-11-10";
    const { days } = resolveShelfLifeDays({ ingredient: chicken, storage: "fridge", userDays: 4 });
    expect(days).toBe(4);
    expect(addDaysKey(purchasedAt, days)).toBe("2026-11-14");
  });
});