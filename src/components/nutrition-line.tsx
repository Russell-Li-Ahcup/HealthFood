import { fmt } from "@/lib/hooks";
import type { Nutrients } from "@/lib/schema/data";
import { cn } from "./ui";

function MiniBar({ value, max, barClassName }: { value: number; max: number; barClassName: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max * 1.15;
  return (
    <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-gray-200/70">
      <div className={cn("h-full rounded-full", over ? "bg-red-400" : barClassName)} style={{ width: `${pct}%` }} />
    </div>
  );
}

const CHIPS: { key: keyof Nutrients; label: string; unit: string; className: string }[] = [
  { key: "kcal", label: "热量", unit: "千卡", className: "bg-brand-50 text-brand-800" },
  { key: "proteinG", label: "蛋白", unit: "g", className: "bg-indigo-50 text-indigo-700" },
  { key: "fatG", label: "脂肪", unit: "g", className: "bg-amber-50 text-amber-700" },
  { key: "carbG", label: "碳水", unit: "g", className: "bg-sky-50 text-sky-700" },
  { key: "fiberG", label: "纤维", unit: "g", className: "bg-emerald-50 text-emerald-700" },
];

export function NutritionChips({ n, compact, className }: { n: Nutrients; compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {CHIPS.map((c) => (
        <span
          key={c.key}
          className={cn("rounded px-1.5 py-px tabular-nums", compact ? "text-[10px]" : "text-[11px]", c.className)}
        >
          {c.label} {fmt(n[c.key], c.key === "kcal" ? 0 : 1)}
          {c.key === "kcal" ? "" : c.unit}
        </span>
      ))}
    </div>
  );
}

const BARS: { key: keyof Nutrients; label: string; barClassName: string }[] = [
  { key: "proteinG", label: "蛋白", barClassName: "bg-indigo-400" },
  { key: "fatG", label: "脂肪", barClassName: "bg-amber-400" },
  { key: "carbG", label: "碳水", barClassName: "bg-sky-400" },
];

/** 一餐的营养合计；有目标时对比显示。 */
export function MealTotalBar({ total, target, className }: { total: Nutrients; target?: Nutrients; className?: string }) {
  const hasTarget = Boolean(target && target.kcal > 0);
  return (
    <div className={cn("rounded-lg bg-gray-50 px-2 py-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="font-medium text-gray-600">本餐合计</span>
        <span className="tabular-nums text-gray-700">
          <b>{fmt(total.kcal)}</b>
          {hasTarget && <span className="text-gray-400"> / {fmt(target!.kcal)}</span>} 千卡
        </span>
      </div>
      {hasTarget ? (
        <div className="mt-1 grid grid-cols-3 gap-2">
          {BARS.map((b) => (
            <div key={b.key}>
              <div className="flex justify-between text-[10px] tabular-nums text-gray-500">
                <span>{b.label}</span>
                <span>
                  {fmt(total[b.key])}/{fmt(target![b.key])}g
                </span>
              </div>
              <MiniBar value={total[b.key]} max={target![b.key]} barClassName={b.barClassName} />
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-1 text-[10px] tabular-nums text-gray-400">
        纤维 {fmt(total.fiberG, 1)}g{hasTarget && target!.fiberG > 0 && ` / ${fmt(target!.fiberG, 1)}g`}
      </div>
    </div>
  );
}
