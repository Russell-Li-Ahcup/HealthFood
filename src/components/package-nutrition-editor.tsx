"use client";

import { useMemo, useState } from "react";
import { EnergyInputUnit, kcalToKj, kjToKcal } from "@/lib/nutrition/energy";
import { servingToPer100g } from "@/lib/nutrition/recipe";
import type { Ingredient, Nutrients } from "@/lib/schema/data";
import { Field, NumberInput, Segmented } from "./ui";

export type NutritionBasis = "per100g" | "per100ml" | "serving";

export function packageNutritionToSave(
  enabled: boolean,
  basis: NutritionBasis,
  per100g: Nutrients,
  serving: Nutrients,
  servingG: number,
): Nutrients | undefined {
  if (!enabled) return undefined;
  const resolved = basis === "serving" ? servingToPer100g(serving, servingG) : per100g;
  // per100ml 与 per100g 共用存储（饮品密度约 1）
  const filled = resolved.kcal > 0 || resolved.proteinG > 0 || resolved.fatG > 0 || resolved.carbG > 0;
  return filled ? resolved : undefined;
}

export function PackageNutritionEditor({
  enabled,
  onEnabledChange,
  basis,
  onBasisChange,
  per100g,
  onPer100gChange,
  servingG,
  onServingGChange,
  serving,
  onServingChange,
  presetIngredient,
  liquid,
}: {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  basis: NutritionBasis;
  onBasisChange: (v: NutritionBasis) => void;
  per100g: Nutrients;
  onPer100gChange: (v: Nutrients) => void;
  servingG: number;
  onServingGChange: (v: number) => void;
  serving: Nutrients;
  onServingChange: (v: Nutrients) => void;
  presetIngredient?: Ingredient;
  /** 牛奶、饮料：营养表多为每 100ml */
  liquid?: boolean;
}) {
  const [energyUnit, setEnergyUnit] = useState<EnergyInputUnit>("kj");
  const isPerStandard = basis === "per100g" || basis === "per100ml";
  const preview = useMemo(() => (basis === "serving" ? servingToPer100g(serving, servingG) : per100g), [basis, serving, servingG, per100g]);
  const active = isPerStandard ? per100g : serving;
  const energyKcal = active.kcal;
  const energyInputValue = energyUnit === "kj" ? (energyKcal > 0 ? kcalToKj(energyKcal) : undefined) : energyKcal || undefined;
  const standardLabel = liquid && (basis === "per100ml" || basis === "per100g") ? "每 100ml" : "每 100g";

  const setPack = (key: keyof Nutrients, v: number | undefined) => onPer100gChange({ ...per100g, [key]: v ?? 0 });
  const setServingField = (key: keyof Nutrients, v: number | undefined) => onServingChange({ ...serving, [key]: v ?? 0 });

  const setEnergy = (v: number | undefined) => {
    const kcal = energyUnit === "kj" ? kjToKcal(v ?? 0) : (v ?? 0);
    if (isPerStandard) setPack("kcal", kcal);
    else setServingField("kcal", kcal);
  };

  const fillFromIngredient = () => {
    if (!presetIngredient) return;
    onEnabledChange(true);
    onPer100gChange({ ...presetIngredient.per100g });
    onBasisChange(liquid ? "per100ml" : "per100g");
  };

  return (
    <div className="mt-4 rounded-xl border border-dashed border-gray-200 p-3">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={enabled} onChange={(e) => onEnabledChange(e.target.checked)} />
        <span>
          <span className="font-medium text-gray-800">按包装营养成分表手动填写</span>
          <span className="mt-0.5 block text-xs text-gray-500">
            包装上 Energy 多为千焦 (kJ)，选 kJ 直接照表填；保存后按千卡参与计算。
          </span>
        </span>
      </label>

      {enabled && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={basis === "per100g" && liquid ? "per100ml" : basis}
              onChange={(v) => onBasisChange(v)}
              options={
                liquid
                  ? [
                      { value: "per100ml", label: "每 100ml" },
                      { value: "serving", label: "每份" },
                    ]
                  : [
                      { value: "per100g", label: "每 100g" },
                      { value: "serving", label: "每份" },
                    ]
              }
            />
            {presetIngredient && (
              <button type="button" className="text-xs text-brand-600 hover:underline" onClick={fillFromIngredient}>
                先从「{presetIngredient.name}」填入再改
              </button>
            )}
          </div>

          {basis === "serving" && (
            <Field label={liquid ? "每份多少 ml" : "每份多少克"} hint={liquid ? "饮品常见 200 ml、250 ml 一杯" : "看包装上「每份（XX g）」"}>
              <NumberInput value={servingG} onChange={(v) => onServingGChange(v ?? (liquid ? 250 : 100))} />
            </Field>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={isPerStandard ? "Energy / 能量" : "Energy / 能量（每份）"}
              hint={energyKcal > 0 ? `≈ ${preview.kcal} 千卡 (kcal)` : "与包装表同一行数字"}
              className="sm:col-span-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  value={energyUnit}
                  onChange={setEnergyUnit}
                  options={[
                    { value: "kj", label: "kJ 千焦" },
                    { value: "kcal", label: "kcal 千卡" },
                  ]}
                />
                <NumberInput value={energyInputValue} onChange={setEnergy} step={energyUnit === "kj" ? 1 : 0.1} className="min-w-[8rem] flex-1" />
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["proteinG", "蛋白质 (g)", 0.1],
                ["fatG", "脂肪 (g)", 0.1],
                ["carbG", "碳水化合物 (g)", 0.1],
                ["fiberG", "膳食纤维 (g)", 0.1],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={isPerStandard ? label : `${label} / 每份`}>
                <NumberInput
                  value={isPerStandard ? per100g[key] : serving[key]}
                  onChange={(v) => (isPerStandard ? setPack(key, v) : setServingField(key, v))}
                  step={0.1}
                />
              </Field>
            ))}
          </div>

          {preview.kcal > 0 && (
            <p className="text-xs text-gray-500">
              {basis === "serving" ? `换算${standardLabel}` : standardLabel}：{preview.kcal} 千卡 · {kcalToKj(preview.kcal)} kJ · 蛋白 {preview.proteinG} g · 脂肪{" "}
              {preview.fatG} g · 碳水 {preview.carbG} g
            </p>
          )}
        </div>
      )}
    </div>
  );
}
