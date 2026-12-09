"use client";

import {
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Snowflake,
  Store,
  TriangleAlert,
  Unlock,
  Utensils,
  Ban,
  ListChecks,
  BookOpen,
  ExternalLink,
  PencilLine,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { markEaten, moveDish, rerollMeal, setCustomMeal, setMealKind, setMealRecipes, setSingleIngredientMeal, swapMeals, toggleLock } from "@/lib/actions";

const MealCompose = dynamic(() => import("@/components/meal-compose").then((m) => m.MealCompose), { ssr: false });
import { DishItemLines, MealAmountText, mealIngredientsTitle } from "@/components/meal-amount";
import { MealTotalBar, NutritionChips } from "@/components/nutrition-line";
import { diffDays } from "@/lib/dates";
import { fmt, useIngredientMap, useProductMap, useRecipeMap, useTargets } from "@/lib/hooks";
import { MEALS_FOR_COUNT } from "@/lib/nutrition/modes";
import { itemsNutrients } from "@/lib/nutrition/recipe";
import { doseSingleIngredient, formatSingleIngredientPreview, mealSlotTarget } from "@/lib/nutrition/single-ingredient";
import { isSnackFriendly, isSnackMeal } from "@/lib/nutrition/snack";
import { computeTargets, scaleNutrients } from "@/lib/nutrition/targets";
import { EAT_OUT_LEVELS, eatOutKcal, type EatOutLevel } from "@/lib/planner/eatOut";
import { formatMealTimeLabel } from "@/lib/nutrition/meal-times";
import {
  CATEGORY_LABEL,
  isUserPlannedMeal,
  isUserRecipe,
  mealDishList,
  mealDishTitle,
  MEAL_LABEL,
  type MealEntry,
  type MealType,
  type Nutrients,
} from "@/lib/schema/data";
import { shortagesForMeal } from "@/lib/inventory/availability";
import { inventoryIngredientId, stockQtyText } from "@/lib/inventory/label";
import { lastTripOnOrBefore } from "@/lib/shopping/schedule";
import { useDataStore } from "@/lib/store/data-store";
import { Button, cn, Input, Modal, NumberInput } from "./ui";

function dishNames(entry: MealEntry, recipes: Map<string, { name: string }>): string[] {
  if (entry.dishes?.length) {
    return entry.dishes.map((d) => d.name || (d.recipeId ? recipes.get(d.recipeId)?.name : undefined) || "菜品");
  }
  if (entry.recipeId && recipes.get(entry.recipeId)) return [recipes.get(entry.recipeId)!.name];
  if (entry.customName) return [entry.customName];
  return [];
}

/** 这一餐的营养目标：日目标按餐次比例分配，外食导致当天目标下调时同比例缩小。 */
export function useMealTarget(mealType: MealType, dayTargetKcal?: number): Nutrients | undefined {
  const targets = useTargets();
  const split = useDataStore((s) => s.data.settings.mealSplit);
  return useMemo(() => {
    if (!targets) return undefined;
    const base = mealSlotTarget(targets, split, mealType);
    const ratio = dayTargetKcal !== undefined && targets.kcal > 0 ? dayTargetKcal / targets.kcal : 1;
    return scaleNutrients(base, ratio);
  }, [targets, split, mealType, dayTargetKcal]);
}

export function useShelfRisk(entry: MealEntry, tripDates: string[]) {
  const ing = useIngredientMap();
  return useMemo(() => {
    const trip = lastTripOnOrBefore(entry.date, tripDates);
    if (!trip || entry.kind !== "home") return { freeze: [] as string[], risk: [] as string[] };
    const since = diffDays(entry.date, trip);
    const freeze: string[] = [];
    const risk: string[] = [];
    for (const item of entry.items) {
      const i = ing.get(item.ingredientId);
      if (!i || i.storage === "freezer" || since < i.shelfLifeDays) continue;
      (i.freezable ? freeze : risk).push(i.name);
    }
    return { freeze, risk };
  }, [entry, tripDates, ing]);
}

export function MealCell({
  entry,
  tripDates,
  compact,
  planMode,
  prev,
  next,
  dayTargetKcal,
}: {
  entry: MealEntry;
  tripDates: string[];
  compact?: boolean;
  planMode?: boolean;
  /** 同一天的上一餐 / 下一餐，用于上移、下移对调。 */
  prev?: MealEntry;
  next?: MealEntry;
  dayTargetKcal?: number;
}) {
  const settings = useDataStore((s) => s.data.settings);
  const inventory = useDataStore((s) => s.data.inventory);
  const productsList = useDataStore((s) => s.data.products);
  const mealEntries = useDataStore((s) => s.data.mealEntries);
  const recipes = useRecipeMap();
  const ing = useIngredientMap();
  const products = useProductMap();
  const [menu, setMenu] = useState(false);
  const [startView, setStartView] = useState<"main" | "compose">("main");
  const [busy, setBusy] = useState(false);
  const recipe = entry.recipeId ? recipes.get(entry.recipeId) : undefined;
  const userPlanned = isUserPlannedMeal(entry, recipe, recipes);
  const presetPlaceholder = Boolean(planMode && entry.kind === "home" && entry.items.length > 0 && !userPlanned);
  const n = itemsNutrients(entry.items, ing, products);
  const { freeze, risk } = useShelfRisk(entry, tripDates);
  const shortages = useMemo(() => {
    if (entry.kind !== "home" || entry.items.length === 0) return [];
    return shortagesForMeal(entry, inventory, productsList, mealEntries, ing);
  }, [entry, inventory, productsList, mealEntries, ing]);
  const stockGap = presetPlaceholder && shortages.length > 0;
  const names = dishNames(entry, recipes);
  const dishes = mealDishList(entry, names[0]);
  const mealTarget = useMealTarget(entry.mealType, dayTargetKcal);
  const canSwap = (other?: MealEntry) => Boolean(planMode && !compact && other && !entry.eaten && !other.eaten);
  const title =
    names.length > 0
      ? names.join("、")
      : mealDishTitle(entry) ||
        (entry.items.length > 0 ? mealIngredientsTitle(entry.items, (id) => ing.get(id), (id) => (id ? products.get(id) : undefined)) : "还没定菜");
  const openMenu = (view: "main" | "compose" = "main") => {
    setStartView(view);
    setMenu(true);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className={cn(
          "group relative rounded-xl p-2.5 text-left ring-1 transition",
          entry.kind === "eat_out"
            ? "bg-sky-50 ring-sky-100"
            : entry.kind === "skip"
              ? "bg-gray-50 ring-gray-100"
              : presetPlaceholder
                ? stockGap
                  ? "bg-amber-50/90 ring-2 ring-amber-300 hover:ring-amber-400"
                  : "bg-gray-50/60 ring-gray-100/80 hover:ring-gray-200"
                : planMode && userPlanned
                  ? "bg-white ring-2 ring-brand-200 shadow-sm hover:ring-brand-300"
                  : "bg-white ring-gray-100 hover:ring-brand-200",
          entry.eaten && "opacity-60",
          busy && "animate-pulse",
        )}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-medium text-gray-400">
            {MEAL_LABEL[entry.mealType]}
            <span className="ml-1 font-normal text-gray-300">{formatMealTimeLabel(entry.mealType, settings)}</span>
          </span>
          <div className="flex items-center gap-0.5 text-gray-400">
            {entry.locked && <Lock size={12} className="text-brand-600" />}
            {entry.eaten && <Check size={12} className="text-brand-600" />}
            {freeze.length > 0 && <Snowflake size={12} className="text-sky-500" aria-label="需冷冻保存" />}
            {risk.length > 0 && <TriangleAlert size={12} className="text-amber-500" aria-label="保质期风险" />}
            {stockGap && <TriangleAlert size={12} className="text-amber-600" aria-label="库存不够" />}
            {canSwap(prev) && (
              <button
                onClick={() => run(() => swapMeals(entry, prev!))}
                className="rounded p-0.5 hover:bg-gray-100 hover:text-gray-700"
                title={`和${MEAL_LABEL[prev!.mealType]}对调`}
                aria-label="上移"
              >
                <ChevronUp size={14} />
              </button>
            )}
            {canSwap(next) && (
              <button
                onClick={() => run(() => swapMeals(entry, next!))}
                className="rounded p-0.5 hover:bg-gray-100 hover:text-gray-700"
                title={`和${MEAL_LABEL[next!.mealType]}对调`}
                aria-label="下移"
              >
                <ChevronDown size={14} />
              </button>
            )}
            <button onClick={() => openMenu("main")} className="rounded p-0.5 hover:bg-gray-100 hover:text-gray-700" aria-label="操作">
              <MoreHorizontal size={14} />
            </button>
          </div>
        </div>
        <button className="mt-0.5 block w-full text-left" onClick={() => openMenu(entry.kind === "home" && entry.items.length === 0 ? "compose" : "main")}>
          {entry.kind === "home" && (
            <>
              {presetPlaceholder && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[12px] leading-snug text-gray-500">营养占位（推荐）</span>
                  {stockGap ? (
                    <span className="rounded bg-amber-200/80 px-1 py-px text-[9px] font-semibold text-amber-950">库存不够</span>
                  ) : (
                    <span className="rounded bg-emerald-100/80 px-1 py-px text-[9px] font-medium text-emerald-800">库存够做</span>
                  )}
                </div>
              )}
              {planMode && userPlanned && (
                <span className="inline-block rounded bg-brand-100 px-1 py-px text-[9px] font-semibold text-brand-700">我的</span>
              )}
              {dishes.length === 0 ? (
                <>
                  <div className={cn("font-medium leading-snug text-gray-800", compact ? "text-sm" : "text-[13px]")}>{title}</div>
                  <div className="mt-0.5 text-[11px] text-gray-400">点这里自己配，或指定菜品</div>
                </>
              ) : compact ? (
                <ul className="mt-0.5 space-y-0.5" title={title}>
                  {dishes.map((d) => (
                    <li key={d.id} className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium text-gray-800">{d.name}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-gray-400">{fmt(itemsNutrients(d.items, ing, products).kcal)} 千卡</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-1 space-y-1.5">
                  {dishes.map((d) => {
                    const dn = itemsNutrients(d.items, ing, products);
                    return (
                      <div key={d.id} className="rounded-lg bg-white/80 px-2 py-1.5 ring-1 ring-gray-100">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={cn("min-w-0 truncate text-[13px] font-medium", stockGap ? "text-amber-950" : "text-gray-800")}>
                            {d.name}
                            {d.scale !== 1 && <span className="ml-1 text-[10px] font-normal text-gray-400">{d.scale} 份</span>}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-gray-500">{fmt(dn.kcal)} 千卡</span>
                        </div>
                        <DishItemLines items={d.items} ingredients={ing} products={products} muted={presetPlaceholder} className="mt-1" />
                        <NutritionChips n={dn} compact className="mt-1" />
                      </div>
                    );
                  })}
                </div>
              )}
              {stockGap && (
                <div className="mt-1 text-[11px] font-medium leading-snug text-amber-800">缺：{shortages.map((s) => s.name).join("、")}</div>
              )}
              {dishes.length > 0 &&
                (compact ? <NutritionChips n={n} compact className="mt-1.5" /> : <MealTotalBar total={n} target={mealTarget} className="mt-1.5" />)}
            </>
          )}
          {entry.kind === "eat_out" && (
            <>
              <div className="flex items-center gap-1 text-[13px] font-medium text-sky-700">
                <Store size={13} /> 外出就餐
              </div>
              <div className="mt-0.5 text-[11px] text-sky-600/70">
                约 {fmt(eatOutKcal(entry))} 千卡{entry.eatOutLevel && entry.eatOutLevel !== "custom" && ` · ${EAT_OUT_LEVELS[entry.eatOutLevel].label}`}
              </div>
            </>
          )}
          {entry.kind === "skip" && <div className="text-[13px] text-gray-400">不吃</div>}
        </button>
        {entry.kind === "home" && !entry.eaten && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openMenu("compose");
            }}
            className="mt-1 inline-flex items-center gap-0.5 rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700"
          >
            <Plus size={11} /> 自己配
          </button>
        )}
        {!compact && presetPlaceholder && entry.kind === "home" && !entry.locked && !entry.eaten && entry.items.length > 0 && (
          <button
            onClick={() => run(() => rerollMeal(entry))}
            className="absolute bottom-1.5 right-1.5 hidden rounded-md bg-white p-1 text-gray-400 shadow-sm ring-1 ring-gray-100 hover:text-brand-600 group-hover:block"
            title={stockGap ? "换一个库存够的" : "换一个推荐"}
          >
            <RefreshCw size={12} />
          </button>
        )}
        {!compact && !presetPlaceholder && entry.kind === "home" && !entry.locked && !entry.eaten && entry.items.length > 0 && (
          <button
            onClick={() => run(() => rerollMeal(entry))}
            className="absolute bottom-1.5 right-1.5 hidden rounded-md bg-white p-1 text-gray-400 shadow-sm ring-1 ring-gray-100 hover:text-brand-600 group-hover:block"
            title="换一个"
          >
            <RefreshCw size={12} />
          </button>
        )}
      </div>
      {menu && (
        <MealMenu
          entry={entry}
          open
          startView={startView}
          onClose={() => setMenu(false)}
          run={run}
          freeze={freeze}
          risk={risk}
          shortages={presetPlaceholder ? shortages : []}
          mealTarget={mealTarget}
        />
      )}
    </>
  );
}

function MealMenu({
  entry,
  open,
  startView,
  onClose,
  run,
  freeze,
  risk,
  shortages,
  mealTarget,
}: {
  entry: MealEntry;
  open: boolean;
  startView: "main" | "compose";
  onClose: () => void;
  run: (fn: () => Promise<void>) => Promise<void>;
  freeze: string[];
  risk: string[];
  shortages: { name: string }[];
  mealTarget?: Nutrients;
}) {
  const recipes = useDataStore((s) => s.data.recipes);
  const ing = useIngredientMap();
  const products = useProductMap();
  const recipeMap = useRecipeMap();
  const [view, setView] = useState<"main" | "eatout" | "pick" | "compose" | "single">(startView);
  const [level, setLevel] = useState<EatOutLevel>(entry.eatOutLevel ?? "normal");
  const [custom, setCustom] = useState<number | undefined>(entry.eatOutKcal ?? 800);
  const [query, setQuery] = useState("");
  const [singleQuery, setSingleQuery] = useState("");
  const [singlePick, setSinglePick] = useState<{ ingredientId: string; productId?: string } | null>(null);
  const [picked, setPicked] = useState<string[]>(() =>
    entry.dishes?.map((d) => d.recipeId).filter((id): id is string => Boolean(id)) ?? (entry.recipeId ? [entry.recipeId] : []),
  );
  const mealsPerDay = useDataStore((s) => s.data.settings.mealsPerDay);
  const recipe = entry.recipeId ? recipeMap.get(entry.recipeId) : undefined;
  const type = entry.mealType === "snack2" ? "snack" : entry.mealType;
  const names = dishNames(entry, recipeMap);
  const dishes = mealDishList(entry, names[0] || recipe?.name);
  const dayMeals = MEALS_FOR_COUNT[mealsPerDay];

  useEffect(() => {
    if (open) {
      setView(startView);
      setPicked(entry.dishes?.map((d) => d.recipeId).filter((id): id is string => Boolean(id)) ?? (entry.recipeId ? [entry.recipeId] : []));
    }
  }, [open, startView, entry]);

  const act = (fn: () => Promise<void>) => {
    onClose();
    setView("main");
    void run(fn);
  };

  const close = () => {
    onClose();
    setView("main");
  };

  return (
    <Modal open={open} onClose={close} title={`${entry.date} ${MEAL_LABEL[entry.mealType]}`} wide={view === "compose"}>
      {view === "compose" && (
        <MealCompose
          entry={entry}
          onBack={() => setView("main")}
          onSave={(items, customName, saveRecipe) => act(() => setCustomMeal(entry, items, { name: customName, saveRecipe }))}
        />
      )}
      {view === "main" && (
        <div className="space-y-4">
          {entry.kind === "home" && dishes.length > 0 && (
            <div className="space-y-2">
              <MealTotalBar total={itemsNutrients(entry.items, ing, products)} target={mealTarget} />
              {dishes.map((dish) => {
                const dishRecipe = dish.recipeId ? recipeMap.get(dish.recipeId) : undefined;
                const dn = itemsNutrients(dish.items, ing, products);
                const snackOk = isSnackFriendly(dish.items, ing);
                const targets = dayMeals.filter((m) => m !== entry.mealType && (!isSnackMeal(m) || snackOk));
                return (
                  <div key={dish.id} className="rounded-xl bg-gray-50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold">{dish.name || dishRecipe?.name || "菜品"}</div>
                      {!entry.eaten && targets.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => e.target.value && act(() => moveDish(entry, dish.id, e.target.value as MealType))}
                          className="rounded-lg bg-white px-2 py-1 text-xs text-gray-600 ring-1 ring-gray-200"
                          aria-label="把这道菜移到其他餐"
                        >
                          <option value="">移到…</option>
                          {targets.map((m) => (
                            <option key={m} value={m}>
                              {MEAL_LABEL[m]}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      {dish.scale} 份 · {fmt(dn.kcal)} 千卡
                      {dishRecipe ? ` · 约 ${dishRecipe.cookMinutes} 分钟` : ""}
                    </div>
                    <NutritionChips n={dn} className="mt-1.5" />
                    {!snackOk && dayMeals.some(isSnackMeal) && <p className="mt-1 text-[11px] text-gray-400">含肉类或主食，不能移到加餐。</p>}
                    <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      {dish.items.map((i) => {
                        const product = i.productId ? products.get(i.productId) : undefined;
                        return (
                          <li key={`${dish.id}-${i.productId ?? ""}-${i.ingredientId}`} className="flex justify-between gap-2">
                            <span className="truncate">{product?.name ?? ing.get(i.ingredientId)?.name ?? "已删除"}</span>
                            <MealAmountText grams={i.grams} product={product} ingredient={ing.get(i.ingredientId)} />
                          </li>
                        );
                      })}
                    </ul>
                    {(dishRecipe?.guideUrl || dishRecipe?.guideNotes) && (
                      <div className="mt-2 space-y-1 border-t border-gray-200/80 pt-2">
                        {dishRecipe.guideUrl && (
                          <a
                            href={/^https?:\/\//i.test(dishRecipe.guideUrl.trim()) ? dishRecipe.guideUrl.trim() : `https://${dishRecipe.guideUrl.trim()}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"
                          >
                            <ExternalLink size={12} /> 制作视频 / 文档
                          </a>
                        )}
                        {dishRecipe.guideNotes && <p className="whitespace-pre-wrap text-xs text-gray-600">{dishRecipe.guideNotes}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
              {freeze.length > 0 && (
                <p className="flex items-center gap-1 text-xs text-sky-600">
                  <Snowflake size={12} /> {freeze.join("、")} 距采购日较久，采购后请冷冻，提前一晚解冻。
                </p>
              )}
              {risk.length > 0 && (
                <p className="flex items-center gap-1 text-xs text-amber-600">
                  <TriangleAlert size={12} /> {risk.join("、")} 可能已过保质期，建议补购或换菜。
                </p>
              )}
              {shortages.length > 0 && (
                <p className="flex items-center gap-1 rounded-lg bg-amber-100/80 px-2 py-1.5 text-xs font-medium text-amber-950">
                  <TriangleAlert size={12} /> 当前库存不够：{shortages.map((s) => s.name).join("、")}。可点「换一组」或去采购。
                </p>
              )}
              <SingleIngredientNotes entry={entry} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setView("compose")}>
              <Plus size={16} /> 自己配这餐
            </Button>
            <Button variant="secondary" onClick={() => setView("single")}>
              <PencilLine size={16} /> 记下实际吃的
            </Button>
            <Button variant="secondary" onClick={() => setView("pick")}>
              <BookOpen size={16} /> 指定菜品
            </Button>
            {entry.kind === "home" && !entry.eaten && (
              <Button variant="secondary" onClick={() => act(() => rerollMeal(entry))} disabled={entry.locked}>
                <RefreshCw size={16} /> 换一组
              </Button>
            )}
            {entry.kind === "home" && (
              <Button variant="secondary" onClick={() => act(() => toggleLock(entry))}>
                {entry.locked ? <Unlock size={16} /> : <Lock size={16} />} {entry.locked ? "解除锁定" : "锁定这餐"}
              </Button>
            )}
            {entry.kind !== "eat_out" && (
              <Button variant="secondary" onClick={() => setView("eatout")}>
                <Store size={16} /> 外出就餐
              </Button>
            )}
            {entry.kind !== "skip" && (
              <Button variant="secondary" onClick={() => act(() => setMealKind(entry, "skip"))}>
                <Ban size={16} /> 这餐不吃
              </Button>
            )}
            {entry.kind !== "home" && (
              <Button variant="secondary" onClick={() => act(() => setMealKind(entry, "home"))}>
                <Utensils size={16} /> 改回在家吃
              </Button>
            )}
            {entry.kind === "eat_out" && (
              <Button variant="secondary" onClick={() => setView("eatout")}>
                <Store size={16} /> 修改外食热量
              </Button>
            )}
            <Button variant={entry.eaten ? "secondary" : "primary"} onClick={() => act(() => markEaten(entry, !entry.eaten))}>
              <ListChecks size={16} /> {entry.eaten ? "取消已吃" : "标记已吃"}
            </Button>
          </div>
          {entry.kind === "home" && <p className="text-xs text-gray-400">标记已吃会按到期日从早到晚扣减库存。锁定的餐在重新生成时保持不变。</p>}
        </div>
      )}

      {view === "eatout" && (
        <div className="space-y-3">
          <p className="text-sm text-gray-500">估算这顿外食的热量，当天其余在家的餐会自动减量；吃得特别多时，后两天也会少量减少。</p>
          {(Object.keys(EAT_OUT_LEVELS) as (keyof typeof EAT_OUT_LEVELS)[]).map((k) => (
            <button
              key={k}
              onClick={() => setLevel(k)}
              className={cn("flex w-full items-center justify-between rounded-xl px-4 py-3 ring-1", level === k ? "bg-brand-50 ring-brand-500" : "ring-gray-200")}
            >
              <span>
                <span className="font-medium">{EAT_OUT_LEVELS[k].label}</span>
                <span className="ml-2 text-xs text-gray-500">{EAT_OUT_LEVELS[k].hint}</span>
              </span>
              <span className="text-sm text-gray-500">约 {EAT_OUT_LEVELS[k].kcal} 千卡</span>
            </button>
          ))}
          <button
            onClick={() => setLevel("custom")}
            className={cn("flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1", level === "custom" ? "bg-brand-50 ring-brand-500" : "ring-gray-200")}
          >
            <span className="font-medium">自定义</span>
            <NumberInput value={custom} onChange={setCustom} className="max-w-32" onClick={(e) => e.stopPropagation()} />
          </button>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setView("main")}>
              返回
            </Button>
            <Button onClick={() => act(() => setMealKind(entry, "eat_out", { level, kcal: level === "custom" ? custom : undefined }))}>确定</Button>
          </div>
        </div>
      )}

      {view === "single" && (
        <SingleIngredientView
          entry={entry}
          query={singleQuery}
          onQuery={setSingleQuery}
          pick={singlePick}
          onPick={setSinglePick}
          onBack={() => {
            setView("main");
            setSinglePick(null);
            setSingleQuery("");
          }}
          onConfirm={(ingredientId, productId) => act(() => setSingleIngredientMeal(entry, ingredientId, productId))}
        />
      )}

      {view === "pick" && (
        <div className="space-y-3">
          <Input placeholder="搜索独立菜品（可多选）" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {recipes
              .filter((r) => r.mealTypes.includes(type) && (!query || r.name.includes(query)))
              .filter((r) => !isSnackMeal(entry.mealType) || isSnackFriendly(r.items, ing))
              .sort((a, b) => Number(isUserRecipe(b)) - Number(isUserRecipe(a)) || a.name.localeCompare(b.name, "zh"))
              .map((r) => {
                const on = picked.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setPicked((list) => (on ? list.filter((id) => id !== r.id) : [...list, r.id]))}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left ring-1",
                      on ? "bg-brand-50 ring-brand-400" : "ring-transparent hover:bg-gray-50",
                    )}
                  >
                    <span className="text-sm">
                      <span className={cn("mr-2 inline-flex h-4 w-4 items-center justify-center rounded border text-[10px]", on ? "border-brand-600 bg-brand-600 text-white" : "border-gray-300 text-transparent")}>
                        ✓
                      </span>
                      {r.name}
                      <span className="ml-2 text-[11px] text-gray-400">{isUserRecipe(r) ? "我的" : "推荐"}</span>
                    </span>
                    <span className="text-xs text-gray-400">{fmt(itemsNutrients(r.items, ing, products).kcal)} 千卡</span>
                  </button>
                );
              })}
          </div>
          <p className="text-xs text-gray-400">可勾选多道独立菜品（如馒头、煮鸡蛋、拍黄瓜）。确认后按 1 份计并自动锁定。</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setView("main")}>
              返回
            </Button>
            <Button disabled={picked.length === 0} onClick={() => act(() => setMealRecipes(entry, picked))}>
              确定（{picked.length} 道）
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SingleIngredientNotes({ entry }: { entry: MealEntry }) {
  const profile = useDataStore((s) => s.data.profile);
  const logs = useDataStore((s) => s.data.weightLogs);
  const split = useDataStore((s) => s.data.settings.mealSplit);
  const ing = useIngredientMap();
  const products = useProductMap();
  const warnings = useMemo(() => {
    if (!profile || entry.kind !== "home" || entry.items.length !== 1) return [];
    const item = entry.items[0];
    const ingredient = ing.get(item.ingredientId);
    if (!ingredient) return [];
    return doseSingleIngredient({
      ingredient,
      product: item.productId ? products.get(item.productId) : undefined,
      daily: computeTargets(profile, logs),
      mealType: entry.mealType,
      mealSplit: split,
    }).warnings;
  }, [profile, logs, split, entry, ing, products]);
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-1">
      {warnings.map((w) => (
        <p key={w} className="flex items-center gap-1 text-xs text-amber-700">
          <TriangleAlert size={12} /> {w}
        </p>
      ))}
    </div>
  );
}

function SingleIngredientView({
  entry,
  query,
  onQuery,
  pick,
  onPick,
  onBack,
  onConfirm,
}: {
  entry: MealEntry;
  query: string;
  onQuery: (q: string) => void;
  pick: { ingredientId: string; productId?: string } | null;
  onPick: (p: { ingredientId: string; productId?: string } | null) => void;
  onBack: () => void;
  onConfirm: (ingredientId: string, productId?: string) => void;
}) {
  const ingredients = useDataStore((s) => s.data.ingredients);
  const productsList = useDataStore((s) => s.data.products);
  const inventory = useDataStore((s) => s.data.inventory);
  const profile = useDataStore((s) => s.data.profile);
  const logs = useDataStore((s) => s.data.weightLogs);
  const split = useDataStore((s) => s.data.settings.mealSplit);
  const ing = useIngredientMap();
  const products = useProductMap();

  const stockByIng = useMemo(() => {
    const map = new Map<string, { g: number; productId?: string }>();
    for (const lot of inventory) {
      if (lot.status !== "active" || lot.quantityG <= 0) continue;
      const ingredientId = inventoryIngredientId(lot, products);
      if (!ingredientId) continue;
      const prev = map.get(ingredientId);
      map.set(ingredientId, {
        g: (prev?.g ?? 0) + lot.quantityG,
        productId: prev?.productId ?? lot.productId,
      });
    }
    return map;
  }, [inventory, products]);

  const options = useMemo(() => {
    const q = query.trim();
    return ingredients
      .filter((i) => !q || i.name.includes(q) || CATEGORY_LABEL[i.category].includes(q))
      .map((i) => {
        const stock = stockByIng.get(i.id);
        const product = stock?.productId ? products.get(stock.productId) : productsList.find((p) => p.ingredientId === i.id);
        return {
          ingredientId: i.id,
          productId: product?.id,
          name: product?.name ?? i.name,
          inStock: Boolean(stock && stock.g > 0),
          stockG: stock?.g ?? 0,
        };
      })
      .sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.name.localeCompare(b.name, "zh"));
  }, [ingredients, query, stockByIng, products, productsList]);

  const dose = useMemo(() => {
    if (!pick || !profile) return null;
    const ingredient = ing.get(pick.ingredientId);
    if (!ingredient) return null;
    return doseSingleIngredient({
      ingredient,
      product: pick.productId ? products.get(pick.productId) : undefined,
      daily: computeTargets(profile, logs),
      mealType: entry.mealType,
      mealSplit: split,
    });
  }, [pick, profile, logs, split, entry.mealType, ing, products]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-500">这顿没按菜单吃完时，选你实际吃的那一样记下来。用量按这餐目标估，后面几餐会自动补上。</p>
      <Input placeholder="搜你吃了什么（有库存的排前面）" value={query} onChange={(e) => onQuery(e.target.value)} />
      {dose && (
        <div className="rounded-xl bg-gray-50 p-3 text-sm">
          <div className="font-medium text-gray-800">{dose.name}</div>
          <div className="mt-1 text-gray-600">{formatSingleIngredientPreview(dose)}</div>
          {dose.warnings.map((w) => (
            <p key={w} className="mt-1 flex items-center gap-1 text-xs text-amber-700">
              <TriangleAlert size={12} /> {w}
            </p>
          ))}
        </div>
      )}
      <div className="max-h-[40vh] space-y-1 overflow-y-auto">
        {options.map((opt) => {
          const on = pick?.ingredientId === opt.ingredientId && pick?.productId === opt.productId;
          const ingredient = ing.get(opt.ingredientId);
          const product = opt.productId ? products.get(opt.productId) : undefined;
          return (
            <button
              key={`${opt.ingredientId}:${opt.productId ?? ""}`}
              type="button"
              onClick={() => onPick({ ingredientId: opt.ingredientId, productId: opt.productId })}
              className={cn(
                "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left ring-1",
                on ? "bg-brand-50 ring-brand-400" : "ring-transparent hover:bg-gray-50",
              )}
            >
              <span className="text-sm">
                {opt.name}
                {opt.inStock && (
                  <span className="ml-2 text-[11px] text-emerald-700">库存 {stockQtyText(opt.stockG, product, ingredient)}</span>
                )}
              </span>
              <span className="text-[11px] text-gray-400">{CATEGORY_LABEL[ingredient?.category ?? "other"]}</span>
            </button>
          );
        })}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>
          返回
        </Button>
        <Button disabled={!pick} onClick={() => pick && onConfirm(pick.ingredientId, pick.productId)}>
          记下来
        </Button>
      </div>
    </div>
  );
}
