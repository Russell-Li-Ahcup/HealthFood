import { describe, expect, it } from "vitest";
import { presetIngredients, presetRecipes } from "@/data/presets";
import { defaultMealSplit } from "@/lib/nutrition/modes";
import {
  createEmptyData,
  defaultSettings,
  EPOCH,
  mealEntryId,
  type HealthData,
  type MealEntry,
  type Profile,
  type ShoppingTrip,
} from "@/lib/schema/data";
import { effectiveTripDates, laterShortageMealIds, moveDishIn, planWeekIn, setSingleIngredientMealIn, swapMealsIn } from "./actions";

const settings = defaultSettings(EPOCH); // 每周六采购
const doneTrip = (date: string) => ({ id: `trip_${date}`, date, status: "done", items: [] }) as unknown as ShoppingTrip;

describe("effectiveTripDates", () => {
  it("adds a catch-up trip today when the last scheduled trip was not done", () => {
    const dates = effectiveTripDates({ settings, shoppingTrips: [] }, "2026-10-12", "2026-10-15");
    expect(dates).toContain("2026-10-15");
    expect(dates).toContain("2026-10-17");
  });

  it("does not add a catch-up trip once the last scheduled trip is done", () => {
    const dates = effectiveTripDates({ settings, shoppingTrips: [doneTrip("2026-10-10")] }, "2026-10-12", "2026-10-15");
    expect(dates).not.toContain("2026-10-15");
  });

  it("keeps a completed catch-up trip as a trip date", () => {
    const dates = effectiveTripDates({ settings, shoppingTrips: [doneTrip("2026-10-15")] }, "2026-10-12", "2026-10-16");
    expect(dates).toContain("2026-10-15");
    expect(dates).not.toContain("2026-10-16");
  });
});

const now = "2026-11-10T12:00:00.000Z";
const profile: Profile = {
  updatedAt: now,
  gender: "male",
  birthDate: "1996-10-01",
  heightCm: 175,
  weightKg: 60,
  activityLevel: 3,
  mode: "gain",
  gainPace: "steady",
  calorieAdjustKcal: 0,
};

function plannedDay(): HealthData {
  const data: HealthData = {
    ...createEmptyData(),
    profile,
    settings: {
      ...defaultSettings(now),
      mealsPerDay: 3,
      mealSplit: defaultMealSplit(3),
      onboarded: true,
    },
    ingredients: presetIngredients(now),
    recipes: presetRecipes(now),
  };
  return planWeekIn(data, now, { weekStart: "2026-11-07", untilDate: "2026-11-13", fromDate: "2026-11-10" });
}

describe("setSingleIngredientMealIn", () => {
  it("locks a single-ingredient breakfast and rebalances the rest of the day", () => {
    const before = plannedDay();
    const breakfast = before.mealEntries.find((e) => e.id === mealEntryId("2026-11-10", "breakfast"))!;
    const lunchBefore = before.mealEntries.find((e) => e.id === mealEntryId("2026-11-10", "lunch"))!;
    const after = setSingleIngredientMealIn(before, now, breakfast, "p-egg");
    const locked = after.mealEntries.find((e) => e.id === breakfast.id)!;
    const lunchAfter = after.mealEntries.find((e) => e.id === lunchBefore.id)!;
    expect(locked.locked).toBe(true);
    expect(locked.items).toHaveLength(1);
    expect(locked.items[0].ingredientId).toBe("p-egg");
    expect(JSON.stringify(lunchAfter.items)).not.toEqual(JSON.stringify(lunchBefore.items));
  });
});

describe("swapMealsIn", () => {
  it("swaps lunch and dinner contents, keeps slots and locks both", () => {
    const before = plannedDay();
    const lunch = before.mealEntries.find((e) => e.id === mealEntryId("2026-11-10", "lunch"))!;
    const dinner = before.mealEntries.find((e) => e.id === mealEntryId("2026-11-10", "dinner"))!;
    const after = swapMealsIn(before, now, lunch.id, dinner.id);
    const lunchAfter = after.mealEntries.find((e) => e.id === lunch.id)!;
    const dinnerAfter = after.mealEntries.find((e) => e.id === dinner.id)!;
    expect(lunchAfter.mealType).toBe("lunch");
    expect(lunchAfter.items).toEqual(dinner.items);
    expect(dinnerAfter.items).toEqual(lunch.items);
    expect(lunchAfter.locked && dinnerAfter.locked).toBe(true);
  });

  it("does not touch eaten meals", () => {
    const base = plannedDay();
    const lunchId = mealEntryId("2026-11-10", "lunch");
    const before = { ...base, mealEntries: base.mealEntries.map((e) => (e.id === lunchId ? { ...e, eaten: true } : e)) };
    expect(swapMealsIn(before, now, lunchId, mealEntryId("2026-11-10", "dinner"))).toBe(before);
  });
});

describe("moveDishIn", () => {
  const meal = (mealType: MealEntry["mealType"], dishes: MealEntry["dishes"]): MealEntry => ({
    id: mealEntryId("2026-11-10", mealType),
    date: "2026-11-10",
    mealType,
    kind: "home",
    locked: false,
    eaten: false,
    scale: 1,
    items: dishes.flatMap((d) => d.items),
    dishes,
    updatedAt: now,
  });
  const chicken = { id: "d-chicken", name: "西兰花炒鸡胸", items: [{ ingredientId: "p-chicken_breast", grams: 150 }], scale: 1 };
  const egg = { id: "d-egg", name: "煮鸡蛋", items: [{ ingredientId: "p-egg", grams: 100 }], scale: 1 };
  const data = (): HealthData => ({
    ...createEmptyData(),
    profile,
    ingredients: presetIngredients(now),
    mealEntries: [meal("lunch", [chicken, egg]), meal("dinner", [])],
  });

  it("moves one dish to another meal of the same day", () => {
    const after = moveDishIn(data(), now, mealEntryId("2026-11-10", "lunch"), "d-egg", "dinner");
    const lunch = after.mealEntries.find((e) => e.mealType === "lunch")!;
    const dinner = after.mealEntries.find((e) => e.mealType === "dinner")!;
    expect(lunch.dishes.map((d) => d.name)).toEqual(["西兰花炒鸡胸"]);
    expect(dinner.dishes.map((d) => d.name)).toEqual(["煮鸡蛋"]);
    expect(dinner.items).toEqual(egg.items);
    expect(lunch.locked && dinner.locked).toBe(true);
  });

  it("refuses to move meat into a snack slot but allows eggs", () => {
    const before = data();
    expect(moveDishIn(before, now, mealEntryId("2026-11-10", "lunch"), "d-chicken", "snack")).toBe(before);
    const after = moveDishIn(before, now, mealEntryId("2026-11-10", "lunch"), "d-egg", "snack");
    expect(after.mealEntries.find((e) => e.mealType === "snack")?.dishes.map((d) => d.name)).toEqual(["煮鸡蛋"]);
  });
});

describe("laterShortageMealIds", () => {
  it("includes later unlocked home meals that lack stock after reserving this meal", () => {
    const breakfast: MealEntry = {
      id: mealEntryId("2026-11-10", "breakfast"),
      date: "2026-11-10",
      mealType: "breakfast",
      kind: "home",
      locked: true,
      eaten: false,
      scale: 1,
      items: [{ ingredientId: "p-egg", grams: 228 }],
      dishes: [{ id: "d", name: "鸡蛋", items: [{ ingredientId: "p-egg", grams: 228 }], scale: 1 }],
      updatedAt: now,
    };
    const later: MealEntry = {
      id: mealEntryId("2026-11-11", "lunch"),
      date: "2026-11-11",
      mealType: "lunch",
      kind: "home",
      locked: false,
      eaten: false,
      scale: 1,
      items: [{ ingredientId: "p-oats", grams: 200 }],
      dishes: [{ id: "d2", name: "燕麦", items: [{ ingredientId: "p-oats", grams: 200 }], scale: 1 }],
      updatedAt: now,
    };
    const data: HealthData = {
      ...createEmptyData(),
      profile,
      ingredients: presetIngredients(now),
      mealEntries: [breakfast, later],
      inventory: [
        {
          id: "lot-oats",
          ingredientId: "p-oats",
          quantityG: 40,
          purchasedAt: "2026-11-07",
          expiresAt: "2027-01-01",
          storage: "room",
          status: "active",
          updatedAt: now,
        },
      ],
    };
    expect([...laterShortageMealIds(data, breakfast, "2026-11-13")]).toEqual([later.id]);
  });
});
