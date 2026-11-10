import type { MealType, Settings } from "@/lib/schema/data";

export type MealTimeWindow = { start: string; end: string };

/** 建议用餐时段（24h，仅作计划参考，不是闹钟）。 */
export const DEFAULT_MEAL_TIMES: Record<MealType, MealTimeWindow> = {
  breakfast: { start: "07:00", end: "09:00" },
  lunch: { start: "11:30", end: "13:00" },
  snack: { start: "15:00", end: "16:30" },
  dinner: { start: "18:00", end: "19:30" },
  snack2: { start: "21:00", end: "22:30" },
};

function fmtHm(t: string): string {
  const [h, m] = t.split(":");
  return `${Number(h)}:${m ?? "00"}`;
}

export function mealTimeWindow(mealType: MealType, settings?: Pick<Settings, "mealTimes">): MealTimeWindow {
  return settings?.mealTimes?.[mealType] ?? DEFAULT_MEAL_TIMES[mealType];
}

export function formatMealTimeLabel(mealType: MealType, settings?: Pick<Settings, "mealTimes">): string {
  const w = mealTimeWindow(mealType, settings);
  return `${fmtHm(w.start)}–${fmtHm(w.end)}`;
}

export function defaultMealTimesFor(mealsPerDay: 3 | 4 | 5): Record<string, MealTimeWindow> {
  const keys: MealType[] =
    mealsPerDay === 3
      ? ["breakfast", "lunch", "dinner"]
      : mealsPerDay === 4
        ? ["breakfast", "lunch", "snack", "dinner"]
        : ["breakfast", "lunch", "snack", "dinner", "snack2"];
  return Object.fromEntries(keys.map((k) => [k, DEFAULT_MEAL_TIMES[k]]));
}
