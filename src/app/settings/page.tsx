"use client";

import { Cloud, Download, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DietExclusionEditor, ShoppingScheduleEditor, StorageSpaceEditor } from "@/components/settings-editors";
import { Button, Card, Field, Input, PageTitle, Segmented } from "@/components/ui";
import { replanCurrentWeek } from "@/lib/actions";
import { defaultMealTimesFor, formatMealTimeLabel, mealTimeWindow } from "@/lib/nutrition/meal-times";
import { defaultMealSplit, MEALS_FOR_COUNT, MODE_CONFIG } from "@/lib/nutrition/modes";
import { MEAL_LABEL, type Settings } from "@/lib/schema/data";
import { downloadBackup, importBackup } from "@/lib/storage/backup";
import { useDataStore } from "@/lib/store/data-store";

export default function SettingsPage() {
  const settings = useDataStore((s) => s.data.settings);
  const mode = useDataStore((s) => s.data.profile?.mode ?? "maintain");
  const ingredients = useDataStore((s) => s.data.ingredients);
  const [s, setS] = useState<Settings>(settings);
  const [saved, setSaved] = useState(false);
  const [importError, setImportError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const meals = MEALS_FOR_COUNT[s.mealsPerDay];
  const splitTotal = meals.reduce((sum, m) => sum + (s.mealSplit[m] ?? 0), 0);

  const save = async () => {
    await useDataStore.getState().setSettings({
      mealsPerDay: s.mealsPerDay,
      mealSplit: Object.fromEntries(meals.map((m) => [m, (s.mealSplit[m] ?? 0) / (splitTotal || 1)])),
      mealSplitCustomized: s.mealSplitCustomized,
      mealTimes: s.mealTimes,
      dietTags: s.dietTags,
      shopping: s.shopping,
      storageSpace: s.storageSpace,
    });
    await replanCurrentWeek();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-4">
      <PageTitle
        title="设置"
        subtitle="修改后点击保存，会按营养重排当前采购周期里今天起未锁定的餐，并按这些菜更新采购量"
        action={<Button onClick={save}>{saved ? "已保存" : "保存并重排这段菜单"}</Button>}
      />

      <Card title="餐次与热量分配">
        <Segmented
          value={s.mealsPerDay}
          onChange={(n) =>
            setS({
              ...s,
              mealsPerDay: n,
              mealSplit: defaultMealSplit(n),
              mealTimes: { ...defaultMealTimesFor(n), ...s.mealTimes } as NonNullable<Settings["mealTimes"]>,
              mealSplitCustomized: n !== MODE_CONFIG[mode].defaultMealsPerDay,
            })
          }
          options={[
            { value: 3, label: "3 餐" },
            { value: 4, label: "4 餐" },
            { value: 5, label: "5 餐" },
          ]}
        />
        <div className="mt-4 space-y-3">
          {meals.map((m) => {
            const pct = Math.round(((s.mealSplit[m] ?? 0) / (splitTotal || 1)) * 100);
            const times = mealTimeWindow(m, s);
            return (
              <div key={m} className="space-y-2 rounded-xl bg-gray-50 p-3 ring-1 ring-gray-100">
                <div className="flex items-center gap-3">
                  <span className="w-14 text-sm font-medium">{MEAL_LABEL[m]}</span>
                  <span className="text-xs text-gray-400">{formatMealTimeLabel(m, s)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-14">
                  <Field label="开始" className="!mb-0 min-w-[6.5rem]">
                    <Input
                      type="time"
                      value={times.start}
                      onChange={(e) =>
                        setS({
                          ...s,
                          mealTimes: { ...defaultMealTimesFor(s.mealsPerDay), ...s.mealTimes, [m]: { ...times, start: e.target.value } } as NonNullable<Settings["mealTimes"]>,
                        })
                      }
                    />
                  </Field>
                  <Field label="结束" className="!mb-0 min-w-[6.5rem]">
                    <Input
                      type="time"
                      value={times.end}
                      onChange={(e) =>
                        setS({
                          ...s,
                          mealTimes: { ...defaultMealTimesFor(s.mealsPerDay), ...s.mealTimes, [m]: { ...times, end: e.target.value } } as NonNullable<Settings["mealTimes"]>,
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="flex items-center gap-3">
                <span className="hidden w-14 sm:block" />
                <input
                  type="range"
                  min={5}
                  max={60}
                  value={Math.round((s.mealSplit[m] ?? 0) * 100)}
                  onChange={(e) => setS({ ...s, mealSplit: { ...s.mealSplit, [m]: Number(e.target.value) / 100 }, mealSplitCustomized: true })}
                  className="flex-1 accent-[var(--brand-600)]"
                />
                <span className="w-12 text-right text-sm text-gray-600">{pct}%</span>
                </div>
              </div>
            );
          })}
          <p className="text-xs text-gray-400">上面时段会显示在「饮食计划」和首页每一餐旁，方便你对几点吃有数。</p>
          <p className="text-xs text-gray-400">保存时会自动归一化为 100%。{MODE_CONFIG[mode].label}默认 {MODE_CONFIG[mode].defaultMealsPerDay} 餐。</p>
          <button className="text-xs text-brand-600 hover:underline" onClick={() => setS({ ...s, mealSplit: defaultMealSplit(s.mealsPerDay), mealSplitCustomized: false })}>
            恢复默认比例
          </button>
        </div>
      </Card>

      <Card title="采购安排">
        <ShoppingScheduleEditor value={s.shopping} onChange={(shopping) => setS({ ...s, shopping })} />
      </Card>

      <Card title="冰箱空位">
        <StorageSpaceEditor value={s.storageSpace} onChange={(storageSpace) => setS({ ...s, storageSpace })} />
      </Card>

      <Card title="忌口食材">
        <DietExclusionEditor ingredients={ingredients} value={s.dietTags} onChange={(dietTags) => setS({ ...s, dietTags })} />
      </Card>

      <Card title="数据与同步">
        <div className="flex flex-wrap gap-2">
          <Link href="/settings/sync">
            <Button variant="secondary">
              <Cloud size={16} /> 云同步设置
            </Button>
          </Link>
          <Button variant="secondary" onClick={() => downloadBackup(useDataStore.getState().data)}>
            <Download size={16} /> 导出备份
          </Button>
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> 导入备份
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file || !confirm("导入会用备份文件覆盖本机全部数据（云同步配置除外），确定继续？")) return;
              try {
                setImportError("");
                await importBackup(file);
              } catch (err) {
                setImportError(err instanceof Error ? err.message : "导入失败");
              }
            }}
          />
        </div>
        {importError && <p className="mt-2 text-sm text-red-600">{importError}</p>}
        <p className="mt-2 text-xs text-gray-400">数据保存在本机浏览器（IndexedDB）中。备份文件不含云盘账号密码。</p>
      </Card>
    </div>
  );
}
