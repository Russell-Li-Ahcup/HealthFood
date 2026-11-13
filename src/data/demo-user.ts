import { todayKey } from "@/lib/dates";
import { defaultMealSplit } from "@/lib/nutrition/modes";
import { EPOCH, type HealthData, type Profile } from "@/lib/schema/data";

/** 本地/预览测试用固定档案，避免每次从引导页填身体数据。已有完整档案时不会覆盖。 */
export const DEMO_PROFILE: Omit<Profile, "updatedAt"> = {
  gender: "male",
  birthDate: "1998-06-15",
  heightCm: 175,
  weightKg: 70,
  activityLevel: 2,
  mode: "maintain",
  gainPace: "steady",
  calorieAdjustKcal: 0,
  baselineWeightKg: 70,
};

export function needsDemoUser(data: HealthData): boolean {
  return !data.profile || !data.settings.onboarded;
}

export function seedDemoUser(data: HealthData, now = new Date().toISOString()): HealthData {
  const today = todayKey();
  const profile: Profile = { ...DEMO_PROFILE, updatedAt: now };
  const weightLogs = data.weightLogs.some((w) => w.id === today)
    ? data.weightLogs
    : [...data.weightLogs, { id: today, date: today, weightKg: profile.weightKg, updatedAt: now }];
  return {
    ...data,
    profile,
    settings: {
      ...data.settings,
      mealsPerDay: 3,
      mealSplit: data.settings.mealSplitCustomized ? data.settings.mealSplit : defaultMealSplit(3),
      onboarded: true,
      onboardingDraft: undefined,
      updatedAt: data.settings.updatedAt === EPOCH ? now : data.settings.updatedAt,
    },
    weightLogs,
  };
}
