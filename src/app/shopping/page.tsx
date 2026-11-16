"use client";

/* eslint-disable @next/next/no-img-element -- 商品照片是本地压缩后的 data URL */

import {
  CalendarClock,
  Check,
  ClipboardCopy,
  Heart,
  Library,
  Minus,
  PackageCheck,
  Plus,
  Refrigerator,
  Settings2,
  ShoppingCart,
  Snowflake,
  Trash2,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { NutritionBasis, PackageNutritionEditor, packageNutritionToSave } from "@/components/package-nutrition-editor";
import { ProductPhotoPreview } from "@/components/product-photo-preview";
import { ProductPhotosEditor } from "@/components/product-photos-editor";
import { ProductPhotoInput } from "@/components/product-photo-input";
import {
  buyGForQty,
  buyQtyUnitLabel,
  defaultCountWeightG,
  inferBuyMode,
  inferCountUnit,
  inferPiecesPerPack,
  inferPortionStyle,
  portionStyleLabel,
  qtyTextLine,
} from "@/lib/product-count";
import {
  defaultPackAmount,
  formatPackSize,
  inferPackUnit,
  packPurchaseLabel,
  productPackUnit,
  type PackUnit,
} from "@/lib/product-pack";
import { packProductPhotos, productPhotosList } from "@/lib/product-photos";
import { defaultShelfLifeDays, resolveShelfLifeDays } from "@/lib/inventory/shelf-life";
import { StorageSpaceEditor } from "@/components/settings-editors";
import { Badge, Button, Card, cn, Empty, Field, Input, Modal, NumberInput, PageTitle, Segmented, Select } from "@/components/ui";
import {
  addProductToList,
  assignProduct,
  completeTrip,
  deleteProduct,
  deleteShoppingTrip,
  itemKey,
  ensurePlans,
  refreshTrips,
  removeListItem,
  reopenTrip,
  saveProduct,
  setItemFreeze,
  setPackCount,
  toggleProductRepeat,
  toggleTripItem,
} from "@/lib/actions";
import { diffDays, formatDay, formatDayWeek, todayKey } from "@/lib/dates";
import { fmt, fmtGrams, useIngredientMap } from "@/lib/hooks";
import {
  CATEGORY_LABEL,
  FRIDGE_SLOT_LABEL,
  FRIDGE_SLOTS,
  generateId,
  PRODUCT_COUNT_UNITS,
  type Ingredient,
  type Nutrients,
  type Product,
  type ProductPhotoItem,
  type ShoppingItem,
  type MealEntry,
  type ShoppingTrip,
} from "@/lib/schema/data";
import { findProductByName, searchProducts } from "@/lib/shopping/catalog";
import { tripTotal, uncoveredNeeds } from "@/lib/shopping/demand";
import { evaluateTripStorage, overflowHint, slotFor, storageSpaceOf } from "@/lib/shopping/storage";
import { ingredientLastUseDate, purchaseShelfGuide, purchaseShelfGuideForManual, retailShelfHint } from "@/lib/shopping/shelf-guide";
import { useDataStore } from "@/lib/store/data-store";

function qtyText(item: ShoppingItem, product: Product | undefined, ing: Map<string, Ingredient>) {
  const packG = product?.packG ?? item.packG;
  if (!product && item.ingredientId) {
    const ingr = ing.get(item.ingredientId);
    if (ingr) {
      return `${item.buyQty} ${item.buyUnit}${item.buyG > 0 ? ` · 约 ${item.buyG}g` : ""}`;
    }
  }
  return qtyTextLine(item.buyQty, product, packG, item.buyG, ing);
}

function shelfGuideForItem(
  item: ShoppingItem,
  trip: ShoppingTrip,
  product: Product | undefined,
  ing: Map<string, Ingredient>,
  entries: MealEntry[],
) {
  const ingredientId = item.ingredientId ?? product?.ingredientId;
  const ingredient = ingredientId ? ing.get(ingredientId) : undefined;
  const lastUse = ingredientLastUseDate(entries, trip.coversFrom, trip.coversTo, ingredientId);
  if (ingredient) {
    return purchaseShelfGuide({ purchaseDate: trip.date, lastUseDate: lastUse, ingredient, frozen: item.freeze });
  }
  if (ingredientId) return null;
  return purchaseShelfGuideForManual(trip.date, trip.coversTo);
}

function tripText(trip: ShoppingTrip, ing: Map<string, Ingredient>, products: Map<string, Product>, entries: MealEntry[]) {
  const lines = [`【采购清单】${formatDayWeek(trip.date)}`, "（买时对照包装上的到期/最佳食用日期）", ""];
  for (const i of trip.items) {
    const product = i.productId ? products.get(i.productId) : undefined;
    const name = product?.name ?? ing.get(i.ingredientId ?? "")?.name ?? "商品";
    const slot = slotFor(i.ingredientId ? ing.get(i.ingredientId) : undefined, i.freeze);
    const guide = shelfGuideForItem(i, trip, product, ing, entries);
    lines.push(`□ ${name} ${qtyText(i, product, ing)}（${FRIDGE_SLOT_LABEL[slot]}）`);
    if (guide) lines.push(`   ↳ ${guide.shopLine}；${guide.detailLine}`);
  }
  const total = tripTotal(trip);
  if (total > 0) lines.push(`\n预计花费约 ${fmt(total)} 元`);
  return lines.join("\n");
}

export default function ShoppingPage() {
  const trips = useDataStore((s) => s.data.shoppingTrips);
  const productList = useDataStore((s) => s.data.products);
  const entries = useDataStore((s) => s.data.mealEntries);
  const inventory = useDataStore((s) => s.data.inventory);
  const ingredients = useDataStore((s) => s.data.ingredients);
  const settings = useDataStore((s) => s.data.settings);
  const ing = useIngredientMap();
  const products = useMemo(() => new Map(productList.map((p) => [p.id, p])), [productList]);
  const space = storageSpaceOf(settings);
  const today = todayKey();
  const [completing, setCompleting] = useState<ShoppingTrip | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<Product | null | "new">(null);
  const [forNeed, setForNeed] = useState<{ tripId: string; ingredientId: string } | null>(null);
  const [restockOpen, setRestockOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      await ensurePlans();
      await refreshTrips();
    })();
  }, []);

  const open = useMemo(
    () =>
      [...trips.filter((t) => t.status === "planned")].sort((a, b) =>
        a.date >= today && b.date >= today ? a.date.localeCompare(b.date) : a.date >= today ? -1 : b.date >= today ? 1 : b.date.localeCompare(a.date),
      ),
    [trips, today],
  );
  const done = useMemo(() => trips.filter((t) => t.status === "done").sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6), [trips]);
  const current = open[0];
  const onList = new Set((current?.items ?? []).map((i) => i.productId).filter(Boolean));
  const currentMissing = useMemo(
    () => (current ? uncoveredNeeds(current, entries, ingredients, inventory, productList, today) : []),
    [current, entries, ingredients, inventory, productList, today],
  );
  const repeatOffList = useMemo(
    () => productList.filter((p) => p.repeat && !onList.has(p.id)),
    [productList, onList],
  );

  const copy = async (trip: ShoppingTrip) => {
    await navigator.clipboard.writeText(tripText(trip, ing, products, entries));
    setCopied(trip.id);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="space-y-4">
      <PageTitle
        title="采购清单"
        subtitle="清单由系统根据饮食计划、库存和常买商品自动算出；你主要核对数量、勾选买完即可。"
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/settings">
              <Button variant="secondary">
                <Settings2 size={16} /> 采购日
              </Button>
            </Link>
            <Button
              onClick={() =>
                void (async () => {
                  await ensurePlans();
                  await refreshTrips();
                })()
              }
            >
              <ShoppingCart size={16} /> 更新采购建议
            </Button>
            <Button variant="secondary" onClick={() => setEditing("new")}>
              <Library size={16} /> 录入商品
            </Button>
          </div>
        }
      />

      {restockOpen && (
        <RestockModal
          tripId={current?.id}
          products={productList}
          missing={currentMissing}
          repeatOffList={repeatOffList}
          onList={onList}
          onNeed={(ingredientId) => current && setForNeed({ tripId: current.id, ingredientId })}
          onClose={() => setRestockOpen(false)}
          pasteActive={!editing && !forNeed}
        />
      )}

      <FridgeSpaceCard current={current} ingredients={ing} products={products} />

      {open.length === 0 && (
        <Empty
          action={
            <Button
              onClick={() =>
                void (async () => {
                  await ensurePlans();
                  await refreshTrips();
                })()
              }
            >
              <ShoppingCart size={16} /> 更新采购建议
            </Button>
          }
        >
          还没有采购日清单。确认「设置 → 采购日」后点「更新采购建议」，或先去饮食计划生成菜单。
        </Empty>
      )}

      {open.map((trip) => {
        const days = diffDays(trip.date, today);
        const checked = trip.items.filter((i) => i.checked).length;
        const total = tripTotal(trip);
        const missing = uncoveredNeeds(trip, entries, ingredients, inventory, productList, today);
        return (
          <Card
            key={trip.id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {formatDayWeek(trip.date)}
                <Badge className={days < 0 ? "bg-red-50 text-red-600 ring-red-200" : days === 0 ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-gray-50 text-gray-600 ring-gray-200"}>
                  {days < 0 ? `已过 ${-days} 天` : days === 0 ? "今天" : `${days} 天后`}
                </Badge>
              </span>
            }
            action={
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => copy(trip)}>
                  {copied === trip.id ? <Check size={14} /> : <ClipboardCopy size={14} />} {copied === trip.id ? "已复制" : "复制"}
                </Button>
                <Button size="sm" onClick={() => setCompleting(trip)} disabled={trip.items.length === 0}>
                  <PackageCheck size={14} /> 完成采购
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600 hover:bg-red-50"
                  onClick={() => {
                    if (window.confirm(`删除 ${formatDayWeek(trip.date)} 这趟采购清单？商品档案不会删。`)) void deleteShoppingTrip(trip.id);
                  }}
                >
                  <Trash2 size={14} /> 删除本趟
                </Button>
              </div>
            }
          >
            <p className="mb-3 text-xs text-gray-500">
              系统建议 {trip.items.length} 项 · 已勾选 {checked}
              {total > 0 && ` · 预计 ${fmt(total)} 元`}
            </p>
            {trip.items.length === 0 ? (
              <p className="text-sm text-gray-400">
                这周到下次采购前，计划与库存暂时不需要买生鲜。可点「更新采购建议」重算，或用下方「手动加一件」。
              </p>
            ) : (
              <TripItems
                trip={trip}
                entries={entries}
                ingredients={ing}
                products={products}
                space={space}
                onEditProduct={(p) => setEditing(p)}
              />
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setRestockOpen(true)}>
                手动加一件（可选）
              </button>
              <Link href="/plan" className="text-xs text-gray-500 hover:text-brand-600">
                去改饮食计划 →
              </Link>
            </div>
            {missing.length > 0 && (
              <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2">
                <p className="text-xs font-medium text-amber-800">以下缺口还未写进清单（多为没有菜单或档案），点一下可指定要买哪件商品</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {missing.slice(0, 12).map((n) => (
                    <button
                      key={n.ingredientId}
                      className="rounded-full bg-white px-2.5 py-1 text-xs text-amber-900 ring-1 ring-amber-200"
                      onClick={() => setForNeed({ tripId: trip.id, ingredientId: n.ingredientId })}
                    >
                      {ing.get(n.ingredientId)?.name ?? "食材"} · 约 {fmtGrams(n.needG)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>
        );
      })}

      <ProductArchive
        products={productList}
        onList={onList}
        onAdd={(p) => void addProductToList(p, current?.id)}
        onEdit={(p) => setEditing(p)}
      />

      {done.length > 0 && (
        <Card title="已完成的采购">
          <ul className="divide-y divide-gray-50">
            {done.map((t) => (
              <li key={t.id} className="flex items-center justify-between py-2 text-sm">
                <span>
                  {formatDayWeek(t.date)} · {t.items.length} 件{tripTotal(t) > 0 && ` · 约 ${fmt(tripTotal(t))} 元`}
                </span>
                <Button size="sm" variant="ghost" onClick={() => void reopenTrip(t.id)}>
                  <Undo2 size={14} /> 撤销
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600"
                  onClick={() => {
                    if (window.confirm(`删除 ${formatDayWeek(t.date)} 已完成记录？对应入库会一并撤销。`)) void deleteShoppingTrip(t.id);
                  }}
                >
                  <Trash2 size={14} /> 删除
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {completing && <CompleteTripModal trip={completing} products={products} entries={entries} ingredients={ing} onClose={() => setCompleting(null)} />}
      {(editing || forNeed) && (
        <ProductForm
          product={editing && editing !== "new" ? editing : undefined}
          ingredientId={forNeed?.ingredientId}
          ingredients={ingredients}
          mealEntries={entries}
          tripContext={forNeed ? open.find((t) => t.id === forNeed.tripId) : current}
          catalogOnly={!forNeed}
          onClose={() => {
            setEditing(null);
            setForNeed(null);
          }}
          onSave={async (product) => {
            await saveProduct(product);
            if (forNeed) await assignProduct(forNeed.tripId, forNeed.ingredientId, product);
            setEditing(null);
            setForNeed(null);
          }}
          onDelete={
            editing && editing !== "new"
              ? async () => {
                  await deleteProduct(editing.id);
                  setEditing(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function FridgeSpaceCard({
  current,
  ingredients,
  products,
}: {
  current?: ShoppingTrip;
  ingredients: Map<string, Ingredient>;
  products: Map<string, Product>;
}) {
  const settings = useDataStore((s) => s.data.settings);
  const space = storageSpaceOf(settings);
  const fit = current ? evaluateTripStorage(current, ingredients, products, space) : undefined;
  const occupancy = fit ? Object.fromEntries(fit.bySlot.map((s) => [s.slot, s.need] as const)) : undefined;
  const hint = fit ? overflowHint(fit) : undefined;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Refrigerator size={16} className="text-brand-600" />
          冰箱大概还能放多少
        </span>
      }
    >
      {hint && (
        <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <TriangleAlert size={12} className="mr-1 inline" />
          {hint}
        </p>
      )}
      <StorageSpaceEditor
        value={space}
        occupancy={occupancy}
        onChange={(storageSpace) => void useDataStore.getState().setSettings({ storageSpace })}
      />
    </Card>
  );
}

function TripItems({
  trip,
  entries,
  ingredients,
  products,
  space,
  onEditProduct,
}: {
  trip: ShoppingTrip;
  entries: MealEntry[];
  ingredients: Map<string, Ingredient>;
  products: Map<string, Product>;
  space: ReturnType<typeof storageSpaceOf>;
  onEditProduct: (p: Product) => void;
}) {
  const fit = evaluateTripStorage(trip, ingredients, products, space);
  const groups = FRIDGE_SLOTS.map((slot) => ({
    slot,
    meta: fit.bySlot.find((s) => s.slot === slot)!,
    placed: fit.placed.filter((p) => p.slot === slot),
  })).filter((g) => g.placed.length > 0);
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.slot}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-gray-800">{FRIDGE_SLOT_LABEL[group.slot]}</span>
            <span className={cn("text-xs", group.meta.overflow > 0 ? "font-medium text-amber-700" : "text-gray-400")}>
              约 {group.meta.need} 份{group.meta.overflow > 0 ? ` · 估还能放 ${group.meta.room} 份` : ""}
            </span>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {group.placed.map((placed) => {
              const i = placed.item;
              const product = i.productId ? products.get(i.productId) : undefined;
              const key = itemKey(i);
              const shelf = shelfGuideForItem(i, trip, product, ingredients, entries);
              return (
                <li key={key} className={cn("flex gap-3 rounded-2xl p-2 ring-1 ring-gray-100", i.checked && "opacity-60")}>
                  <div className="shrink-0">
                    {product ? (
                      <ProductPhotoPreview product={product} name={product.name} size="md" />
                    ) : (
                      <ProductPhotoPreview name="商品" size="md" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <button
                        onClick={() => void toggleTripItem(trip.id, key)}
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                          i.checked ? "border-brand-600 bg-brand-600 text-white" : "border-gray-300",
                        )}
                      >
                        {i.checked && <Check size={12} />}
                      </button>
                      <button className="min-w-0 text-left" onClick={() => product && onEditProduct(product)}>
                        <div className={cn("text-sm font-medium", i.checked && "line-through")}>
                          {product?.name ?? ingredients.get(i.ingredientId ?? "")?.name ?? "商品"}
                          {!product && i.ingredientId && (
                            <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] font-normal text-sky-700">系统按食材估算</span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400">
                          {[
                            product?.store,
                            product ? portionStyleLabel(product) : undefined,
                            qtyText(i, product, ingredients),
                            i.estPrice !== undefined ? `≈${fmt(i.estPrice, 1)}元` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </button>
                      <button className="ml-auto text-gray-300 hover:text-red-500" onClick={() => void removeListItem(trip.id, key)} title="只从本次清单拿掉，商品档案还在" aria-label="从本次清单拿掉">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <button className="rounded-md border border-gray-200 p-1" onClick={() => void setPackCount(trip.id, key, i.buyQty - 1)} disabled={i.buyQty <= 1}>
                        <Minus size={12} />
                      </button>
                      <span className="text-center text-xs">
                        {i.buyQty} <span className="text-gray-400">{buyQtyUnitLabel(product)}</span>
                      </span>
                      <button className="rounded-md border border-gray-200 p-1" onClick={() => void setPackCount(trip.id, key, i.buyQty + 1)}>
                        <Plus size={12} />
                      </button>
                      {product && (
                        <button
                          className={cn("ml-1 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs", product.repeat ? "text-rose-600" : "text-gray-400")}
                          onClick={() => void toggleProductRepeat(product.id)}
                        >
                          <Heart size={12} fill={product.repeat ? "currentColor" : "none"} /> {product.repeat ? "已收藏" : "下次还买"}
                        </button>
                      )}
                    </div>
                    {shelf && (
                      <div
                        className={cn(
                          "mt-1.5 rounded-lg px-2 py-1 text-[11px] leading-snug",
                          shelf.tight ? "bg-amber-50 text-amber-900 ring-1 ring-amber-100" : "bg-emerald-50/80 text-emerald-900 ring-1 ring-emerald-100",
                        )}
                      >
                        <span className="flex items-start gap-1 font-medium">
                          <CalendarClock size={12} className="mt-0.5 shrink-0" />
                          {shelf.shopLine}
                        </span>
                        <span className="mt-0.5 block pl-4 text-emerald-800/80">{shelf.detailLine}</span>
                      </div>
                    )}
                    {i.warning && (
                      <span className={cn("mt-1 flex items-center gap-1 text-xs", i.freeze ? "text-sky-600" : "text-amber-600")}>
                        {i.freeze ? <Snowflake size={11} /> : <TriangleAlert size={11} />}
                        {i.warning}
                      </span>
                    )}
                    {placed.suggestFreeze && !i.freeze && (
                      <button
                        className="mt-1 flex items-center gap-1 text-xs text-sky-600 hover:underline"
                        onClick={() => void setItemFreeze(trip.id, key, true)}
                      >
                        <Snowflake size={11} /> 冰箱有点满，改放冷冻
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function RestockModal({
  tripId,
  products,
  missing,
  repeatOffList,
  onList,
  onNeed,
  onClose,
  pasteActive,
}: {
  tripId?: string;
  products: Product[];
  missing: { ingredientId: string; needG: number }[];
  repeatOffList: Product[];
  onList: Set<string | undefined>;
  onNeed: (ingredientId: string) => void;
  onClose: () => void;
  pasteActive?: boolean;
}) {
  const ing = useIngredientMap();
  const [busyId, setBusyId] = useState<string | null>(null);

  const addProduct = async (p: Product) => {
    setBusyId(p.id);
    try {
      await addProductToList(p, tripId);
    } finally {
      setBusyId(null);
    }
  };

  const addMissing = async (ingredientId: string) => {
    const favored = products.find((p) => p.ingredientId === ingredientId && p.repeat);
    if (favored) {
      setBusyId(favored.id);
      try {
        await addProductToList(favored, tripId);
      } finally {
        setBusyId(null);
      }
    } else {
      onNeed(ingredientId);
      onClose();
    }
  };

  return (
    <Modal open onClose={onClose} title="手动加一件" wide>
      <p className="mb-4 text-sm text-gray-500">系统已按菜单推荐采购；这里只在你想额外多买时使用。</p>
      <QuickAdd currentTripId={tripId} pasteActive={pasteActive} embedded />
      {missing.length > 0 && (
        <section className="mt-5">
          <h3 className="text-sm font-semibold text-gray-800">按计划还缺</h3>
          <p className="mt-0.5 text-xs text-gray-500">到这趟采购日之间的菜，扣掉库存后还差这些。</p>
          <ul className="mt-2 space-y-1">
            {missing.map((n) => {
              const favored = products.find((p) => p.ingredientId === n.ingredientId && p.repeat);
              return (
                <li key={n.ingredientId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/80 px-3 py-2 ring-1 ring-amber-100">
                  <span className="text-sm text-amber-950">
                    {ing.get(n.ingredientId)?.name ?? "食材"} · 约 {fmtGrams(n.needG)}
                    {favored && <span className="ml-1 text-xs text-amber-800">→ 常用 {favored.name}</span>}
                  </span>
                  <Button size="sm" disabled={busyId === favored?.id} onClick={() => void addMissing(n.ingredientId)}>
                    加入清单
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {repeatOffList.length > 0 && (
        <section className="mt-5">
          <h3 className="text-sm font-semibold text-gray-800">常买 · 还没在本趟清单</h3>
          <ul className="mt-2 divide-y divide-gray-50 rounded-xl ring-1 ring-gray-100">
            {repeatOffList.slice(0, 8).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50 disabled:opacity-50"
                  disabled={busyId === p.id}
                  onClick={() => void addProduct(p)}
                >
                  <ProductPhotoPreview product={p} name={p.name} size="md" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                  <span className="text-xs text-brand-600">{onList.has(p.id) ? "已在清单" : "加入清单"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>完成</Button>
      </div>
    </Modal>
  );
}

function QuickAdd({
  currentTripId,
  pasteActive = true,
  embedded = false,
}: {
  currentTripId?: string;
  pasteActive?: boolean;
  embedded?: boolean;
}) {
  const catalog = useDataStore((s) => s.data.products);
  const ing = useIngredientMap();
  const [name, setName] = useState("");
  const [image, setImage] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const hits = name.trim() ? searchProducts(catalog, name).slice(0, 6) : [];
  const exact = findProductByName(catalog, name);
  const add = async (product?: Product) => {
    const chosen = product ?? exact;
    const label = chosen?.name ?? name.trim();
    if (!label) return;
    setBusy(true);
    try {
      const packed = image ? packProductPhotos([{ role: "brand", dataUrl: image }]) : {};
      const unit = inferPackUnit(label);
      const buyMode = inferBuyMode(label);
      const countUnit = inferCountUnit(label);
      const countWeightG = countUnit ? defaultCountWeightG(countUnit) : undefined;
      const piecesPerPack = buyMode === "pack" ? inferPiecesPerPack(label) : undefined;
      const portionStyle = inferPortionStyle(label, { buyMode, piecesPerPack });
      await addProductToList(
        chosen ??
          ({
            id: generateId(),
            name: label,
            ...packed,
            packUnit: buyMode === "count" ? "g" : unit,
            packPurchaseUnit: unit === "ml" ? "瓶" : "包",
            packG: buyMode === "count" ? countWeightG : defaultPackAmount(unit),
            buyMode,
            countUnit: countUnit ?? (piecesPerPack ? "片" : undefined),
            countWeightG: buyMode === "count" ? countWeightG : undefined,
            piecesPerPack,
            portionStyle: piecesPerPack ? "portionable" : portionStyle,
            repeat: true,
            boughtCount: 0,
            imageRev: 0,
          } satisfies Omit<Product, "updatedAt">),
        currentTripId,
      );
      setName("");
      setImage(undefined);
    } finally {
      setBusy(false);
    }
  };
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ProductPhotoInput image={image} onImageChange={setImage} pasteActive={pasteActive} compact />
        <Input
          value={name}
          placeholder="搜已有商品，或输入新名字加入清单"
          className="min-w-0 flex-1"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void add()}
        />
        <Button disabled={busy || !name.trim()} onClick={() => void add()}>
          <Plus size={16} /> {exact ? "用这件" : "加入清单"}
        </Button>
      </div>
      {hits.length > 0 && (
        <ul className="mt-2 divide-y divide-gray-50 rounded-xl ring-1 ring-gray-100">
          {hits.map((p) => (
            <li key={p.id}>
              <button className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50" onClick={() => void add(p)}>
                <ProductPhotoPreview product={p} name={p.name} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  <span className="text-xs text-gray-400">{productMeta(p, ing)}</span>
                </span>
                <span className="text-xs text-brand-600">加入清单</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-gray-400">
        搜到档案会直接加入清单；新名字会顺便建一条简略档案（细节可稍后点「录入商品」补全）。
      </p>
    </>
  );

  if (embedded) return body;
  return (
    <Card title="本趟要买什么" action={<span className="text-xs text-gray-400">写入当前采购清单</span>}>
      {body}
    </Card>
  );
}

function productMeta(p: Product, ing?: Map<string, Ingredient>) {
  const unit = productPackUnit(p, p.ingredientId && ing ? ing.get(p.ingredientId) : undefined);
  const basis = unit === "ml" ? "100ml" : "100g";
  const size =
    p.buyMode === "count" && p.countUnit
      ? `按${p.countUnit}买${p.countWeightG ? ` · 约 ${p.countWeightG}g/${p.countUnit}` : ""}`
      : p.piecesPerPack && p.countUnit && p.packG
        ? `${formatPackSize(p.packG, unit)}/${packPurchaseLabel(p)} · ${p.piecesPerPack}${p.countUnit}`
        : p.packG
          ? `${formatPackSize(p.packG, unit)}/${packPurchaseLabel(p)}`
          : "";
  return [
    p.store,
    size,
    p.per100g ? `约 ${p.per100g.kcal} 千卡/${basis}` : "",
    p.lastBoughtAt ? `上次 ${formatDay(p.lastBoughtAt)}` : "还没买过",
    p.boughtCount ? `买过 ${p.boughtCount} 次` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function ProductArchive({
  products,
  onList,
  onAdd,
  onEdit,
}: {
  products: Product[];
  onList: Set<string | undefined>;
  onAdd: (p: Product) => void;
  onEdit: (p: Product) => void;
}) {
  const ing = useIngredientMap();
  const [query, setQuery] = useState("");
  const list = searchProducts(products, query);
  return (
    <Card title="商品档案" action={<span className="text-xs text-gray-400">长期保存，下次直接翻出来用</span>}>
      {products.length === 0 ? (
        <p className="text-sm text-gray-400">还没有商品档案。第一次买的时候加上名字和照片，以后都会留在这里。</p>
      ) : (
        <>
          <Input value={query} placeholder="按名称或商店搜索" className="mb-3" onChange={(e) => setQuery(e.target.value)} />
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {list.map((p) => {
              const already = onList.has(p.id);
              return (
                <li key={p.id} className="rounded-2xl ring-1 ring-gray-100">
                  <button className="w-full p-2 text-left hover:bg-gray-50" onClick={() => (already ? onEdit(p) : onAdd(p))}>
                    <ProductPhotoPreview product={p} name={p.name} size="lg" />
                    <div className="mt-2 truncate text-sm font-medium">{p.name}</div>
                    <div className="truncate text-xs text-gray-400">{productMeta(p, ing)}</div>
                    <div className="mt-1 text-xs font-medium text-brand-600">{already ? "已在本次清单" : "加入本次清单"}</div>
                  </button>
                </li>
              );
            })}
          </ul>
          {list.length === 0 && <p className="text-sm text-gray-400">档案里没有叫这个名字的商品。</p>}
        </>
      )}
    </Card>
  );
}

function ProductForm({
  product,
  ingredientId,
  ingredients,
  mealEntries,
  tripContext,
  catalogOnly,
  onClose,
  onSave,
  onDelete,
}: {
  product?: Product;
  ingredientId?: string;
  ingredients: Ingredient[];
  mealEntries?: MealEntry[];
  tripContext?: ShoppingTrip;
  /** 仅保存档案；为 false 时表示补全商品后还要写进清单（缺食材流程）。 */
  catalogOnly?: boolean;
  onClose: () => void;
  onSave: (product: Omit<Product, "updatedAt">) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const preset = ingredientId ? ingredients.find((i) => i.id === ingredientId) : undefined;
  const initialName = product?.name ?? (preset ? `${preset.name}` : "");
  const initialPackUnit = product?.packUnit ?? inferPackUnit(initialName, preset);
  const [name, setName] = useState(initialName);
  const [photos, setPhotos] = useState<ProductPhotoItem[]>(() => productPhotosList(product ?? {}));
  const [packUnit, setPackUnit] = useState<PackUnit>(initialPackUnit);
  const [packPurchaseUnit, setPackPurchaseUnit] = useState<Product["packPurchaseUnit"]>(
    product?.packPurchaseUnit ?? (initialPackUnit === "ml" ? "瓶" : "包"),
  );
  const initialBuyMode = product?.buyMode ?? inferBuyMode(initialName, preset);
  const initialCountUnit = product?.countUnit ?? inferCountUnit(initialName, preset) ?? "个";
  const [buyMode, setBuyMode] = useState<Product["buyMode"]>(initialBuyMode);
  const [countUnit, setCountUnit] = useState<Product["countUnit"]>(initialCountUnit);
  const [countWeightG, setCountWeightG] = useState<number | undefined>(
    product?.countWeightG ?? (initialBuyMode === "count" ? defaultCountWeightG(initialCountUnit, preset) : undefined),
  );
  const [piecesPerPack, setPiecesPerPack] = useState<number | undefined>(
    product?.piecesPerPack ?? inferPiecesPerPack(initialName),
  );
  const defaultPackG =
    initialBuyMode === "count" ? countWeightG ?? defaultCountWeightG(initialCountUnit, preset) : defaultPackAmount(initialPackUnit);
  const [packG, setPackG] = useState<number | undefined>(product?.packG ?? defaultPackG);
  const [portionStyle, setPortionStyle] = useState<Product["portionStyle"]>(
    product?.portionStyle ?? inferPortionStyle(initialName, { buyMode: initialBuyMode, piecesPerPack: product?.piecesPerPack ?? inferPiecesPerPack(initialName) }),
  );
  const [price, setPrice] = useState<number | undefined>(product?.price);
  const [storeName, setStoreName] = useState(product?.store ?? "");
  const [ingId, setIngId] = useState(product?.ingredientId ?? ingredientId ?? "");
  const [repeat, setRepeat] = useState(product?.repeat ?? true);
  const [nutritionOn, setNutritionOn] = useState(Boolean(product?.per100g));
  const [nutritionBasis, setNutritionBasis] = useState<NutritionBasis>(
    product?.per100g ? (initialPackUnit === "ml" ? "per100ml" : "per100g") : initialPackUnit === "ml" ? "per100ml" : "per100g",
  );
  const emptyN = (): Nutrients => ({ kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fiberG: 0 });
  const [packNutrition, setPackNutrition] = useState<Nutrients>(product?.per100g ?? preset?.per100g ?? emptyN());
  const [servingNutrition, setServingNutrition] = useState<Nutrients>(emptyN());
  const [servingG, setServingG] = useState(100);
  const [busy, setBusy] = useState(false);
  const linkedIngredient = ingId ? ingredients.find((i) => i.id === ingId) : undefined;
  const tripShelf =
    linkedIngredient && tripContext && mealEntries
      ? purchaseShelfGuide({
          purchaseDate: tripContext.date,
          lastUseDate: ingredientLastUseDate(mealEntries, tripContext.coversFrom, tripContext.coversTo, linkedIngredient.id),
          ingredient: linkedIngredient,
        })
      : null;
  return (
    <Modal
      open
      onClose={onClose}
      title={product ? "编辑商品档案" : catalogOnly ? "新建商品档案" : "补全商品并加入清单"}
      wide
    >
      {catalogOnly && (
        <p className="mb-3 text-sm text-gray-500">只保存名称、规格、照片和营养，不会加入本趟采购清单。要买时请在清单输入框或档案里点「加入本次清单」。</p>
      )}
      <p className="mb-3 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">
        商品是超市品牌货（如 Lidl 鸡翅），必须归到原料分类（鸡翅）。做「可乐鸡翅」时按原料算，Lidl / Sainsbury 的鸡翅都能用。
      </p>
      <ProductPhotosEditor photos={photos} onChange={setPhotos} pasteActive />
      <div className="grid grid-cols-2 gap-3">
        <Field label="完整商品名" className="col-span-2">
          <Input
            value={name}
            placeholder="例如 全脂牛奶 1L、橙子汁"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (product) return;
              const guessPack = inferPackUnit(name, linkedIngredient);
              const guessBuy = inferBuyMode(name, linkedIngredient);
              const guessCount = inferCountUnit(name, linkedIngredient) ?? countUnit;
              const guessPieces = inferPiecesPerPack(name);
              setBuyMode(guessBuy);
              if (guessCount) setCountUnit(guessCount);
              if (guessBuy === "count") {
                setCountWeightG((w) => w ?? defaultCountWeightG(guessCount, linkedIngredient));
                if (!packG || packG === defaultPackAmount(packUnit)) setPackG(defaultCountWeightG(guessCount, linkedIngredient));
              } else if (guessPieces) {
                setPiecesPerPack((n) => n ?? guessPieces);
                setCountUnit((u) => u ?? "片");
              }
              setPortionStyle(inferPortionStyle(name, { buyMode: guessBuy, piecesPerPack: guessPieces ?? piecesPerPack }));
              if (guessPack !== packUnit) {
                setPackUnit(guessPack);
                setPackPurchaseUnit(guessPack === "ml" ? "瓶" : "包");
                if (nutritionBasis === "per100g" && guessPack === "ml") setNutritionBasis("per100ml");
                if (guessBuy !== "count" && (!packG || packG === defaultPackAmount(packUnit))) setPackG(defaultPackAmount(guessPack));
              }
            }}
          />
        </Field>
        <Field label="采购怎么数" className="col-span-2" hint="香蕉按根买；袋装吐司按包买、吃时按片计">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={buyMode ?? "pack"}
              onChange={(m) => {
                setBuyMode(m);
                if (m === "count") {
                  setPackUnit("g");
                  const w = countWeightG ?? defaultCountWeightG(countUnit ?? "个", linkedIngredient);
                  setCountWeightG(w);
                  setPackG(w);
                }
              }}
              options={[
                { value: "pack", label: "按包装买" },
                { value: "count", label: "按根/个/片买" },
              ]}
            />
            <Select
              value={countUnit ?? "个"}
              onChange={(e) => {
                const u = e.target.value as Product["countUnit"];
                setCountUnit(u);
                if (buyMode === "count" && !countWeightG) setCountWeightG(defaultCountWeightG(u, linkedIngredient));
              }}
              className="max-w-[5.5rem]"
            >
              {PRODUCT_COUNT_UNITS.map((u) => (
                <option key={u} value={u}>
                  单位：{u}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="规格单位" className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={packUnit}
              onChange={(u) => {
                setPackUnit(u);
                if (u === "ml") {
                  setPackPurchaseUnit(packPurchaseUnit === "包" ? "瓶" : packPurchaseUnit);
                  if (nutritionBasis === "per100g") setNutritionBasis("per100ml");
                } else if (nutritionBasis === "per100ml") setNutritionBasis("per100g");
                if (!product?.packG) setPackG(defaultPackAmount(u));
              }}
              options={[
                { value: "ml", label: "液体 ml / L" },
                { value: "g", label: "固体 g / kg" },
              ]}
            />
            {buyMode !== "count" && (
              <Select
                value={packPurchaseUnit ?? "包"}
                onChange={(e) => setPackPurchaseUnit(e.target.value as Product["packPurchaseUnit"])}
                className="max-w-[6rem]"
              >
                {(["瓶", "盒", "袋", "包", "件"] as const).map((u) => (
                  <option key={u} value={u}>
                    按{u}买
                  </option>
                ))}
              </Select>
            )}
          </div>
        </Field>
        {buyMode === "count" ? (
          <Field label={`每${countUnit ?? "个"}大约多少 g`} hint="入库和配餐会按这个换算" className="col-span-2 sm:col-span-1">
            <NumberInput
              value={countWeightG}
              onChange={(v) => {
                setCountWeightG(v);
                setPackG(v);
              }}
            />
          </Field>
        ) : (
          <Field label={packUnit === "ml" ? "一瓶/一盒多少 ml" : "一包多少 g"} hint={packUnit === "ml" ? "常见 250、500、1000" : "整包规格"}>
            <NumberInput value={packG} onChange={setPackG} />
          </Field>
        )}
        {buyMode !== "count" && (
          <Field label="一包里有几个小单位" hint="如 10 片黄油面包；配餐按片加减" className="col-span-2 sm:col-span-1">
            <div className="flex items-center gap-2">
              <NumberInput
                value={piecesPerPack}
                onChange={(v) => {
                  setPiecesPerPack(v);
                  if (v) setPortionStyle("portionable");
                }}
              />
              <span className="text-sm text-gray-500">{countUnit ?? "片"}</span>
            </div>
          </Field>
        )}
        {buyMode !== "count" && !piecesPerPack && (
          <Field label="怎么吃" hint="布丁、杯装酸奶等通常一顿吃完一整包；牛奶、大米可分几次用" className="col-span-2">
            <Segmented
              value={portionStyle ?? "portionable"}
              onChange={setPortionStyle}
              options={[
                { value: "portionable", label: "可分量吃" },
                { value: "whole_pack", label: "只能整包吃" },
              ]}
            />
          </Field>
        )}
        <Field label={buyMode === "count" ? `一${countUnit ?? "个"}价格（元）` : `一${packPurchaseUnit ?? "包"}价格（元）`}>
          <NumberInput value={price} onChange={setPrice} step="0.1" />
        </Field>
        <Field label="在哪买" className="col-span-2">
          <Input value={storeName} placeholder="例如 Lidl" onChange={(e) => setStoreName(e.target.value)} />
        </Field>
        <Field label="归属原料（必选）" hint="例如 Lidl 鸡翅 → 鸡翅；决定菜品用料与入库归类" className="col-span-2">
          <Select value={ingId} onChange={(e) => setIngId(e.target.value)}>
            <option value="">请选择原料分类…</option>
            {ingredients.map((i) => (
              <option key={i.id} value={i.id}>
                {CATEGORY_LABEL[i.category]} · {i.name}
              </option>
            ))}
          </Select>
        </Field>
        {linkedIngredient && (
          <div className="col-span-2 rounded-xl bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-100">
            <p className="font-medium">保质期参考</p>
            <p className="mt-1">{retailShelfHint(linkedIngredient).blurb}</p>
            <p className="mt-1 text-emerald-800/90">
              买回家后入库默认按 <b>{linkedIngredient.shelfLifeDays} 天</b> 记到期
              {linkedIngredient.freezable ? `；冷冻约 ${linkedIngredient.frozenShelfLifeDays ?? 90} 天` : ""}（可在「食材库」调整）。
            </p>
            {tripShelf && (
              <p className="mt-1.5 font-medium text-emerald-950">
                <CalendarClock size={12} className="mr-1 inline" />
                本趟采购：{tripShelf.shopLine}
              </p>
            )}
          </div>
        )}
      </div>
      <PackageNutritionEditor
        enabled={nutritionOn}
        onEnabledChange={setNutritionOn}
        basis={nutritionBasis}
        onBasisChange={setNutritionBasis}
        per100g={packNutrition}
        onPer100gChange={setPackNutrition}
        servingG={servingG}
        onServingGChange={setServingG}
        serving={servingNutrition}
        onServingChange={setServingNutrition}
        presetIngredient={linkedIngredient}
        liquid={packUnit === "ml"}
      />
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        好吃，下次还买这件
      </label>
      <div className="mt-4 flex justify-end gap-2">
        {onDelete && (
          <Button variant="danger" className="mr-auto" onClick={() => void onDelete()}>
            从档案删除
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          取消
        </Button>
        <Button
          disabled={busy || !name.trim() || !ingId}
          onClick={async () => {
            if (!ingId) return;
            setBusy(true);
            try {
              const per100g = packageNutritionToSave(nutritionOn, nutritionBasis, packNutrition, servingNutrition, servingG);
              const packed = packProductPhotos(photos);
              await onSave({
                id: product?.id ?? generateId(),
                name: name.trim(),
                ...packed,
                packG,
                packUnit,
                packPurchaseUnit,
                buyMode,
                countUnit: countUnit ?? undefined,
                countWeightG:
                  buyMode === "count"
                    ? countWeightG
                    : piecesPerPack && packG && piecesPerPack > 0
                      ? Math.round(packG / piecesPerPack)
                      : countWeightG,
                piecesPerPack: buyMode === "count" ? undefined : piecesPerPack,
                portionStyle: buyMode === "count" || piecesPerPack ? "portionable" : portionStyle,
                price,
                store: storeName.trim() || undefined,
                ingredientId: ingId,
                per100g,
                repeat,
                lastBoughtAt: product?.lastBoughtAt,
                boughtCount: product?.boughtCount ?? 0,
                imageRev: product?.imageRev ?? 0,
                imageSyncedRev: product?.imageSyncedRev,
              });
            } finally {
              setBusy(false);
            }
          }}
        >
          {catalogOnly ? "保存档案" : "保存并加入清单"}
        </Button>
      </div>
    </Modal>
  );
}

function CompleteTripModal({
  trip,
  products,
  entries,
  ingredients,
  onClose,
}: {
  trip: ShoppingTrip;
  products: Map<string, Product>;
  entries: MealEntry[];
  ingredients: Map<string, Ingredient>;
  onClose: () => void;
}) {
  const ing = ingredients;
  const [items, setItems] = useState<ShoppingItem[]>(() => trip.items.map((i) => ({ ...i })));
  const [date, setDate] = useState(() => (trip.date > todayKey() ? todayKey() : trip.date));
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="完成采购" wide>
      <p className="mb-3 text-sm text-gray-500">
        核对数量（没买的填 0）。可按包装上剩余保质期填写「保质（天）」，留空则按食材库默认入库；也可之后在库存里改。
      </p>
      <Field label="采购日期" className="mb-3 max-w-48">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="max-h-[50vh] space-y-1 overflow-y-auto">
        {items.map((i) => {
          const product = i.productId ? products.get(i.productId) : undefined;
          const ingredient = i.ingredientId ? ing.get(i.ingredientId) : product?.ingredientId ? ing.get(product.ingredientId) : undefined;
          const storage = i.freeze ? "freezer" : (ingredient?.storage ?? "fridge");
          const defDays = defaultShelfLifeDays(ingredient, storage);
          const shelfLife = resolveShelfLifeDays({ ingredient, storage, userDays: i.shelfLifeDays });
          const shelf = shelfGuideForItem(i, { ...trip, date }, product, ing, entries);
          return (
            <div key={itemKey(i)} className="rounded-lg px-2 py-1.5 hover:bg-gray-50">
              <div className="flex items-center gap-3">
                {product ? <ProductPhotoPreview product={product} name={product.name} size="sm" /> : <ProductPhotoPreview name="" size="sm" />}
                <span className="min-w-0 flex-1 text-sm">
                  {product?.name ?? "商品"}
                  <span className="ml-2 text-xs text-gray-400">{FRIDGE_SLOT_LABEL[slotFor(ingredient, i.freeze)]}</span>
                </span>
                {i.buyQty > 0 && (
                  <div className="flex w-24 flex-col items-end">
                    <span className="text-[10px] text-gray-400">保质(天)</span>
                    <NumberInput
                      value={i.shelfLifeDays}
                      onChange={(v) =>
                        setItems((list) =>
                          list.map((x) =>
                            itemKey(x) !== itemKey(i)
                              ? x
                              : { ...x, shelfLifeDays: v !== undefined && v >= 1 ? Math.round(v) : undefined },
                          ),
                        )
                      }
                      className="!h-8 w-full"
                      placeholder={`${defDays}`}
                    />
                  </div>
                )}
                <NumberInput
                  value={i.buyQty}
                  onChange={(v) =>
                    setItems((list) =>
                      list.map((x) => {
                        if (itemKey(x) !== itemKey(i)) return x;
                        const buyQty = v ?? 0;
                        const packG = x.packG ?? product?.packG;
                        const buyG = product ? buyGForQty(product, buyQty, ingredient) : packG ? buyQty * packG : 0;
                        return { ...x, buyQty, buyG };
                      }),
                    )
                  }
                  className="!h-8 w-24"
                />
                <span className="w-10 text-xs text-gray-500">
                  {i.packG || product?.packG || product?.buyMode === "count" ? buyQtyUnitLabel(product) : "件"}
                </span>
              </div>
              {i.buyQty > 0 && (
                <p className="mt-1 pl-14 text-[11px] text-gray-500">
                  入库默认 {defDays} 天{shelf.usedDefault ? "。" : `，按你填的 ${shelf.days} 天。`}
                </p>
              )}
              {shelf.warnings.map((w) => (
                <p key={w} className="mt-0.5 pl-14 text-[11px] text-amber-800">
                  {w}
                </p>
              ))}
              {shelf && <p className="mt-1 pl-14 text-[11px] text-emerald-800">{shelf.shopLine}</p>}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          取消
        </Button>
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await completeTrip(trip.id, items, date);
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          确认买完
        </Button>
      </div>
    </Modal>
  );
}
