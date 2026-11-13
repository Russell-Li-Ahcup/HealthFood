"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Card, Progress, cn } from "@/components/ui";
import { effectiveTripDates } from "@/lib/actions";
import { formatDay, todayKey, weekStartOf } from "@/lib/dates";
import { fmt } from "@/lib/hooks";
import { useCycleMacroStock } from "@/lib/plan-view";
import { cycleContaining, shoppingCycle } from "@/lib/shopping/schedule";
import { useDataStore } from "@/lib/store/data-store";

function MacroStockRow({
  label,
  supply,
  planned,
  remaining,
  pct,
  className,
}: {
  label: string;
  supply: number;
  planned: number;
  remaining: number;
  pct: number;
  className?: string;
}) {
  const low = planned > 0 && pct < 40;
  const barPct = planned > 0 ? Math.min(100, Math.max(0, pct)) : remaining > 0 ? 100 : 0;
  return (
    <div className={className}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
        <span className="font-medium text-gray-700">{label}</span>
        <span className="text-gray-500">
          库存约 {fmt(supply)}g · 本段计划需 {fmt(planned)}g · 扣完后约剩{" "}
          <span className={cn("font-medium", low ? "text-amber-700" : "text-gray-800")}>{fmt(remaining)}g</span>
          {planned > 0 && <span className="text-gray-400"> （{fmt(pct, 0)}%）</span>}
        </span>
      </div>
      <Progress value={barPct} max={100} barClassName={low ? "bg-amber-500" : pct > 100 ? "bg-emerald-500" : undefined} />
    </div>
  );
}

/** 当前采购周期内，库存按食材折算的蛋白/碳水余量（对照本段未吃计划）。 */
export function CycleMacroStockCard({ className }: { className?: string }) {
  const settings = useDataStore((s) => s.data.settings);
  const shoppingTrips = useDataStore((s) => s.data.shoppingTrips);
  const today = todayKey();
  const tripDates = useMemo(
    () => effectiveTripDates({ settings, shoppingTrips }, weekStartOf(today), today),
    [settings, shoppingTrips, today],
  );
  const cycle = shoppingCycle(tripDates, cycleContaining(tripDates, today).start);
  const macroStock = useCycleMacroStock(cycle.start, cycle.end);

  if (macroStock.proteinPlannedG < 1 && macroStock.carbPlannedG < 1) {
    return (
      <Card className={cn("!p-4", className)}>
        <div className="text-sm font-semibold text-gray-800">本段计划 · 蛋白 / 碳水</div>
        <p className="mt-1 text-xs text-gray-500">
          还没有本采购段的在家菜单。先到 <Link href="/plan" className="text-brand-600 hover:underline">计划</Link> 生成占位。
        </p>
      </Card>
    );
  }

  return (
    <Card className={cn("!p-4", className)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-gray-800">本段计划 · 蛋白 / 碳水</span>
        <span className="text-[11px] text-gray-400">
          {formatDay(cycle.start)} – {formatDay(cycle.end)}
        </span>
      </div>
      <p className="mb-3 text-[11px] leading-snug text-gray-500">
        从本段起点起按在库食材估算：做完未吃的在家计划后，大约还能提供多少蛋白、碳水（占本段需求的百分比）。
        {macroStock.shortageMeals > 0 && (
          <span className="mt-1 block font-medium text-amber-700">
            有 {macroStock.shortageMeals} 餐原料对不上库存，去 <Link href="/plan" className="underline">计划</Link> 重规划或补货。
          </span>
        )}
      </p>
      <MacroStockRow
        label="蛋白"
        supply={macroStock.proteinSupplyG}
        planned={macroStock.proteinPlannedG}
        remaining={macroStock.proteinRemainingG}
        pct={macroStock.proteinRemainingPct}
      />
      <MacroStockRow
        label="碳水"
        supply={macroStock.carbSupplyG}
        planned={macroStock.carbPlannedG}
        remaining={macroStock.carbRemainingG}
        pct={macroStock.carbRemainingPct}
        className="mt-3"
      />
    </Card>
  );
}
