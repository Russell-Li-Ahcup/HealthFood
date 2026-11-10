/** 营养成分表常用千焦；应用内统一存千卡 (kcal)。 */
export const KJ_PER_KCAL = 4.184;

export function kjToKcal(kj: number): number {
  if (!Number.isFinite(kj) || kj <= 0) return 0;
  return Math.round((kj / KJ_PER_KCAL) * 10) / 10;
}

export function kcalToKj(kcal: number): number {
  if (!Number.isFinite(kcal) || kcal <= 0) return 0;
  return Math.round(kcal * KJ_PER_KCAL);
}

export type EnergyInputUnit = "kj" | "kcal";
