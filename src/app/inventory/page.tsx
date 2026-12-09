"use client";

import { Minus, Plus, Snowflake, Trash2, CheckCheck, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { AddItemPanel } from "@/components/add-item-panel";
import { Badge, Button, Card, cn, Empty, Input, Modal, PageTitle, Segmented } from "@/components/ui";
import { formatDay, todayKey, weekStartOf } from "@/lib/dates";
import { fromStockGrams, preferredStockUnit, stockStepAmount, toStockGrams } from "@/lib/inventory/stock-amount";
import { fmtGrams, useIngredientMap, useProductMap } from "@/lib/hooks";
import { daysLeft, EXPIRY_STYLE, expiryLevel } from "@/lib/inventory/expiry";
import { stockName, stockQtyText } from "@/lib/inventory/label";
import { STORAGE_LABEL, type InventoryItem, type StorageType } from "@/lib/schema/data";
import { CycleMacroStockCard } from "@/components/cycle-macro-stock";
import { ProductPhotoPreview } from "@/components/product-photo-preview";
import { useDataStore } from "@/lib/store/data-store";

type StorageFilter = "all" | StorageType;

export default function InventoryPage() {
  const inventory = useDataStore((s) => s.data.inventory);
  const ing = useIngredientMap();
  const products = useProductMap();
  const today = todayKey();
  const [tab, setTab] = useState<"active" | "history">("active");
  const [editing, setEditing] = useState<InventoryItem | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [storageFilter, setStorageFilter] = useState<StorageFilter>("all");

  const active = useMemo(
    () => inventory.filter((i) => i.status === "active" && i.quantityG > 0).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)),
    [inventory],
  );
  const history = useMemo(
    () => inventory.filter((i) => i.status !== "active").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 50),
    [inventory],
  );
  const weekStart = weekStartOf(today);
  const wasted = inventory.filter((i) => i.status === "discarded" && i.updatedAt.slice(0, 10) >= weekStart);
  const wastedG = wasted.reduce((s, i) => s + (i.discardedG ?? 0), 0);
  const counts = { expired: 0, urgent: 0, soon: 0, ok: 0 };
  for (const i of active) counts[expiryLevel(i.expiresAt, today)]++;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return active.filter((item) => {
      if (storageFilter !== "all" && item.storage !== storageFilter) return false;
      if (!q) return true;
      return stockName(item, products, ing).toLowerCase().includes(q);
    });
  }, [active, storageFilter, query, products, ing]);

  const update = (item: InventoryItem, patch: Partial<InventoryItem>) => void useDataStore.getState().upsert("inventory", { ...item, ...patch });

  const stepQty = (item: InventoryItem, dir: 1 | -1) => {
    const product = item.productId ? products.get(item.productId) : undefined;
    const ingredient = item.ingredientId ? ing.get(item.ingredientId) : product?.ingredientId ? ing.get(product.ingredientId) : undefined;
    const unit = preferredStockUnit(product, ingredient, item.quantityG);
    const current = fromStockGrams(item.quantityG, unit, product, ingredient);
    const nextAmount = Math.round((current + dir * stockStepAmount(unit)) * 1000) / 1000;
    if (nextAmount <= 0) update(item, { status: "used", quantityG: 0 });
    else update(item, { quantityG: toStockGrams(nextAmount, unit, product, ingredient) });
  };

  return (
    <div className="space-y-4">
      <PageTitle
        title="库存与保质期"
        subtitle="按包、千克、毫升或个数记家里现有的。完成采购后自动入库，标记已吃时按到期日先后扣减"
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus size={16} /> 加到库存
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatChip label="已过期" value={counts.expired} hot={counts.expired > 0} className="text-red-600" />
        <StatChip label="1 天内" value={counts.urgent} hot={counts.urgent > 0} className="text-orange-600" />
        <StatChip label="3 天内" value={counts.soon} hot={counts.soon > 0} className="text-amber-600" />
        <StatChip label="本周浪费" value={wastedG > 0 ? fmtGrams(wastedG) : 0} hot={wastedG > 0} className="text-gray-700" />
      </div>

      <CycleMacroStockCard />

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: "active", label: `在库（${active.length}）` },
          { value: "history", label: "历史记录" },
        ]}
      />

      {tab === "active" &&
        (active.length === 0 ? (
          <Empty>库存是空的。完成一次采购，或把家里已有的商品加进来。</Empty>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input value={query} placeholder="搜索在库商品" className="sm:max-w-xs" onChange={(e) => setQuery(e.target.value)} />
              <Segmented
                value={storageFilter}
                onChange={setStorageFilter}
                options={[
                  { value: "all", label: "全部" },
                  { value: "fridge", label: "冷藏" },
                  { value: "freezer", label: "冷冻" },
                  { value: "room", label: "常温" },
                ]}
              />
            </div>
            {filtered.length === 0 ? (
              <Empty>没有符合筛选的库存。</Empty>
            ) : (
              <Card className="!p-0">
                <ul className="divide-y divide-gray-50">
                  {filtered.map((item) => {
                    const product = item.productId ? products.get(item.productId) : undefined;
                    const ingredient = item.ingredientId ? ing.get(item.ingredientId) : product?.ingredientId ? ing.get(product.ingredientId) : undefined;
                    const d = daysLeft(item.expiresAt, today);
                    const level = expiryLevel(item.expiresAt, today);
                    return (
                      <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                        {product ? <ProductPhotoPreview product={product} name={product.name} size="sm" /> : null}
                        <div className="min-w-32 flex-1">
                          <div className="flex items-center gap-2 font-medium">
                            {stockName(item, products, ing)}
                            {item.storage === "freezer" && <Snowflake size={14} className="text-sky-500" />}
                            {!product && item.ingredientId && (
                              <span className="rounded bg-sky-50 px-1 text-[10px] font-normal text-sky-700">散装</span>
                            )}
                          </div>
                          <div className="text-xs text-gray-400">
                            {STORAGE_LABEL[item.storage]} · {formatDay(item.purchasedAt)} 买 · {formatDay(item.expiresAt)} 到期
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" className="rounded-md border border-gray-200 p-1" onClick={() => stepQty(item, -1)} aria-label="减少">
                            <Minus size={12} />
                          </button>
                          <span className="min-w-12 text-center text-sm font-medium">{stockQtyText(item.quantityG, product, ingredient)}</span>
                          <button type="button" className="rounded-md border border-gray-200 p-1" onClick={() => stepQty(item, 1)} aria-label="增加">
                            <Plus size={12} />
                          </button>
                        </div>
                        <Badge className={EXPIRY_STYLE[level].className}>{EXPIRY_STYLE[level].label(d)}</Badge>
                        <div className="flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(item)} title="编辑">
                            <Pencil size={14} />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => update(item, { status: "used" })} title="已用完">
                            <CheckCheck size={14} /> 用完
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => update(item, { status: "discarded", discardedG: item.quantityG })} title="丢弃，计入浪费">
                            <Trash2 size={14} /> 丢弃
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </>
        ))}

      {tab === "history" && (
        <Card className="!p-0">
          {history.length === 0 ? (
            <p className="p-6 text-center text-sm text-gray-400">暂无记录</p>
          ) : (
            <ul className="divide-y divide-gray-50">
              {history.map((item) => (
                <li key={item.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span>
                    {stockName(item, products, ing)}
                    <span className="ml-2 text-xs text-gray-400">{formatDay(item.purchasedAt)} 买入</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {item.status === "discarded" ? (
                      <Badge className="bg-red-50 text-red-600 ring-red-100">丢弃 {fmtGrams(item.discardedG ?? 0)}</Badge>
                    ) : (
                      <Badge className="bg-gray-50 text-gray-500 ring-gray-100">已用完</Badge>
                    )}
                    <button
                      className="text-xs text-brand-600 hover:underline"
                      onClick={() =>
                        update(item, {
                          status: "active",
                          discardedG: undefined,
                          quantityG: item.quantityG || item.discardedG || 100,
                        })
                      }
                    >
                      恢复
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing === "new" ? "加到库存" : "编辑库存"} wide>
          <AddItemPanel
            mode="inventory"
            editingLot={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onAdded={() => setEditing(null)}
          />
        </Modal>
      )}
    </div>
  );
}

function StatChip({
  label,
  value,
  hot,
  className,
}: {
  label: string;
  value: number | string;
  hot: boolean;
  className?: string;
}) {
  return (
    <span className={cn("rounded-full px-2.5 py-1 text-xs ring-1 ring-gray-100", hot ? "bg-white" : "bg-gray-50 text-gray-400")}>
      {label} <span className={cn("font-semibold", hot && className)}>{value}</span>
    </span>
  );
}
