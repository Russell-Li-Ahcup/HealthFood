"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Info, RefreshCw, Shuffle, ShoppingCart, Sparkles, BookOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { MealCell } from "@/components/meal-cell";
import { BmiModeHint } from "@/components/mode-switch";
import { Button, Card, cn, Empty, PageTitle, Progress } from "@/components/ui";
import { effectiveTripDates, generatePlan, replanDay } from "@/lib/actions";
import { formatDay, formatDayWeek, isoWeekday, todayKey, WEEKDAY_LABEL, weekStartOf } from "@/lib/dates";
import { fmt, useTargets } from "@/lib/hooks";
import { formatMealTimeLabel } from "@/lib/nutrition/meal-times";
import { MEALS_FOR_COUNT, MODE_CONFIG } from "@/lib/nutrition/modes";
import { MEAL_LABEL, isUserPlannedMeal } from "@/lib/schema/data";
import { useCycleView } from "@/lib/plan-view";
import { cycleContaining, shoppingCycle } from "@/lib/shopping/schedule";
import { useDataStore } from "@/lib/store/data-store";

function defaultDayIndex(dates: string[], today: string): number {
  if (dates.length === 0) return 0;
  if (dates.includes(today)) return dates.indexOf(today);
  const future = dates.findIndex((d) => d >= today);
  return future >= 0 ? future : dates.length - 1;
}

export default function PlanPage() {
  const mode = useDataStore((s) => s.data.profile?.mode ?? "maintain");
  const settings = useDataStore((s) => s.data.settings);
  const mealScheduleHint = useMemo(
    () =>
      MEALS_FOR_COUNT[settings.mealsPerDay]
        .map((m) => `${MEAL_LABEL[m]} ${formatMealTimeLabel(m, settings)}`)
        .join(" · "),
    [settings],
  );
  const shoppingTrips = useDataStore((s) => s.data.shoppingTrips);
  const targets = useTargets();
  const today = todayKey();
  const tripDates = useMemo(
    () => effectiveTripDates({ settings, shoppingTrips }, weekStartOf(today), today),
    [settings, shoppingTrips, today],
  );
  const cycles = useMemo(() => {
    const current = cycleContaining(tripDates, today);
    const later = tripDates.filter((d) => d > current.start);
    return [current.start, ...later];
  }, [tripDates, today]);
  const [idx, setIdx] = useState(0);
  const start = cycles[Math.min(idx, cycles.length - 1)] ?? today;
  const cycle = shoppingCycle(tripDates, start);
  const { days, tripDates: viewTrips, hasPlan, length } = useCycleView(cycle.start, cycle.end);
  const cycleDates = useMemo(() => days.map((d) => d.date), [days]);
  const [dayIdx, setDayIdx] = useState(0);
  useEffect(() => {
    setDayIdx(defaultDayIndex(cycleDates, today));
  }, [cycle.start, cycle.end, cycleDates, today]);
  const day = days[Math.min(dayIdx, Math.max(days.length - 1, 0))];
  const recipes = useDataStore((s) => s.data.recipes);
  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const userMealCount = useMemo(
    () => days.reduce((n, d) => n + d.entries.filter((e) => isUserPlannedMeal(e, e.recipeId ? recipeMap.get(e.recipeId) : undefined, recipeMap)).length, 0),
    [days, recipeMap],
  );
  const [busy, setBusy] = useState(false);
  const [dayBusy, setDayBusy] = useState(false);

  const replannableCount = useMemo(() => {
    if (!day) return 0;
    return day.entries.filter((e) => e.kind === "home" && !e.locked && !e.eaten).length;
  }, [day]);

  const regenerate = async (reseed: boolean) => {
    setBusy(true);
    try {
      await generatePlan(reseed, cycle.start);
    } finally {
      setBusy(false);
    }
  };

  const replanThisDay = async () => {
    if (!day || replannableCount === 0) return;
    setDayBusy(true);
    try {
      await replanDay(day.date);
    } finally {
      setDayBusy(false);
    }
  };

  const weekKcal = days.reduce((s, d) => s + d.total.kcal, 0);

  return (
    <div className="space-y-4">
      <PageTitle
        title="采购周期菜单"
        subtitle={
          targets && (
            <>
              参考每日 {fmt(targets.kcal)} 千卡 / 蛋白 {targets.proteinG} g · 本段 {length} 天；一次只看一天，可逐日翻页
            </>
          )
        }
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex items-center rounded-xl bg-white ring-1 ring-gray-200">
              <button className="p-2 text-gray-500 hover:text-gray-800" disabled={idx <= 0} onClick={() => setIdx((i) => i - 1)} aria-label="上一采购段">
                <ChevronLeft size={18} />
              </button>
              <button className="px-2 text-sm font-medium" onClick={() => setIdx(0)}>
                {formatDay(cycle.start)} – {formatDay(cycle.end)}
              </button>
              <button
                className="p-2 text-gray-500 hover:text-gray-800"
                disabled={idx >= cycles.length - 1}
                onClick={() => setIdx((i) => i + 1)}
                aria-label="下一采购段"
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <Link href="/recipes">
              <Button variant="secondary">
                <BookOpen size={16} /> 我的菜单
              </Button>
            </Link>
            <Button variant="ghost" onClick={() => regenerate(hasPlan)} disabled={busy} className="text-gray-500">
              {hasPlan ? <Shuffle size={16} /> : <Sparkles size={16} />}
              {busy ? "生成中…" : hasPlan ? "重填整段推荐" : `自动占位 ${length} 天`}
            </Button>
          </div>
        }
      />
      <BmiModeHint />
      {hasPlan && userMealCount > 0 ? (
        <p className="rounded-xl bg-brand-50/80 px-3 py-2 text-xs text-brand-800 ring-1 ring-brand-100">
          已安排 {userMealCount} 餐「我的」菜单；灰色/琥珀格为系统推荐占位，琥珀表示库存不够，也可点「换一组」单餐调整。
        </p>
      ) : (
        <p className="rounded-xl bg-white px-3 py-2 text-xs text-gray-500 ring-1 ring-gray-100">
          先到「我的菜单」建菜谱并指定到某一餐；需要时可一键自动占位 {length} 天（推荐菜不进「我的菜单」）。
        </p>
      )}

      {!hasPlan ? (
        <Empty
          action={
            <Button onClick={() => regenerate(false)} disabled={busy}>
              <Sparkles size={16} /> 自动营养占位 {length} 天
            </Button>
          }
        >
          还没有安排。可先指定「我的菜单」，或用推荐菜谱自动占位 {length} 天再去采购页算要买多少。
        </Empty>
      ) : !day ? null : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
            <span className="flex items-center gap-1">
              <Info size={13} /> {MODE_CONFIG[mode].label} · 本段合计 {fmt(weekKcal)} 千卡 · 已锁定/已吃/外出的餐会保留
            </span>
            <span className="text-gray-400">建议用餐：{mealScheduleHint}</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center rounded-xl bg-white ring-1 ring-gray-200">
              <button
                type="button"
                className="p-2 text-gray-500 hover:text-gray-800 disabled:opacity-40"
                disabled={dayIdx <= 0}
                onClick={() => setDayIdx((i) => i - 1)}
                aria-label="前一天"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="min-w-[10rem] px-3 py-2 text-center">
                <div className="text-sm font-semibold text-gray-900">{formatDayWeek(day.date)}</div>
                <div className="text-[11px] text-gray-400">
                  第 {dayIdx + 1} / {length} 天
                  {day.date === today && <span className="ml-1 text-brand-600">· 今天</span>}
                </div>
              </div>
              <button
                type="button"
                className="p-2 text-gray-500 hover:text-gray-800 disabled:opacity-40"
                disabled={dayIdx >= days.length - 1}
                onClick={() => setDayIdx((i) => i + 1)}
                aria-label="后一天"
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <Button
              variant="secondary"
              onClick={() => replanThisDay()}
              disabled={dayBusy || replannableCount === 0}
              title={replannableCount === 0 ? "这天没有可改的推荐餐（可能都已锁定或吃过）" : "库存不够时会自动重排本段后面几天"}
            >
              <RefreshCw size={16} className={dayBusy ? "animate-spin" : undefined} />
              {dayBusy ? "规划中…" : "重新规划这天"}
            </Button>
          </div>

          <Card className={cn("max-w-2xl", day.date === today && "ring-2 ring-brand-400")}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className={cn("text-base font-semibold", day.date === today ? "text-brand-700" : "text-gray-800")}>
                  {WEEKDAY_LABEL[isoWeekday(day.date)]} · {formatDay(day.date)}
                </span>
              </div>
              {day.isTrip && (
                <span className="flex items-center gap-0.5 rounded-full bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700" title="采购日">
                  <ShoppingCart size={12} /> 采购日
                </span>
              )}
            </div>
            <div className="space-y-2">
              {day.entries.map((e, i) => (
                <MealCell
                  key={e.id}
                  entry={e}
                  tripDates={viewTrips}
                  planMode
                  prev={day.entries[i - 1]}
                  next={day.entries[i + 1]}
                  dayTargetKcal={day.targetKcal}
                />
              ))}
            </div>
            <div className="mt-4 space-y-1 border-t border-gray-100 pt-3">
              <div className="flex justify-between text-xs text-gray-500">
                <span className="font-medium text-gray-700">全天合计 {fmt(day.total.kcal)} 千卡</span>
                <span>目标 {fmt(day.targetKcal)}</span>
              </div>
              <Progress value={day.total.kcal} max={day.targetKcal} />
              {targets && (
                <div className="grid grid-cols-4 gap-2 pt-1 text-[11px] tabular-nums text-gray-500">
                  {(
                    [
                      ["蛋白", day.total.proteinG, targets.proteinG],
                      ["脂肪", day.total.fatG, targets.fatG],
                      ["碳水", day.total.carbG, targets.carbG],
                      ["纤维", day.total.fiberG, targets.fiberG],
                    ] as const
                  ).map(([label, value, goal]) => (
                    <div key={label}>
                      <div>{label}</div>
                      <div>
                        <b className="text-gray-700">{fmt(value)}</b>
                        <span className="text-gray-400"> / {fmt(goal)}g</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {day.budget.notes.map((n) => (
                <p key={n} className="text-[11px] leading-snug text-sky-600">
                  {n}
                </p>
              ))}
            </div>
          </Card>

          {length > 1 && (
            <div className="flex max-w-2xl flex-wrap gap-1.5">
              {days.map((d, i) => (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setDayIdx(i)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-medium ring-1 transition",
                    i === dayIdx ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-gray-600 ring-gray-200 hover:ring-brand-200",
                    d.date === today && i !== dayIdx && "ring-brand-200 text-brand-700",
                  )}
                >
                  {formatDay(d.date).replace(/^\d+年/, "")}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
