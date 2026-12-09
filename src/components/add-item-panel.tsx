"use client";

import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { ProductPhotoPreview } from "@/components/product-photo-preview";
import { Badge, Button, cn, Field, Input, NumberInput, Segmented, Select } from "@/components/ui";
import { addLooseToList, addProductToList, saveInventoryLot } from "@/lib/actions";
import { addDaysKey, diffDays, todayKey } from "@/lib/dates";
import { serveStyle } from "@/lib/food/serve";
import { buyQtyUnitLabel, productWholePackOnly } from "@/lib/product-count";
import {
  applyParsedStockAmount,
  availableStockUnits,
  defaultStockAmount,
  fromStockGrams,
  parseStockQuery,
  preferredStockUnit,
  stockConvertHint,
  stockUnitChips,
  stockUnitLabel,
  toStockGrams,
  type StockUnit,
} from "@/lib/inventory/stock-amount";
import {
  defaultShelfLifeDays,
  resolveShelfLifeDays,
  shelfLifeDaysFromLot,
  tierDefaultHint,
} from "@/lib/inventory/shelf-life";
import { draftProductFromName, searchIngredients, searchProducts, sortCatalog } from "@/lib/shopping/catalog";
import {
  CATEGORY_LABEL,
  generateId,
  STORAGE_LABEL,
  type Ingredient,
  type InventoryItem,
  type Product,
  type StorageType,
} from "@/lib/schema/data";
import { useIngredientMap } from "@/lib/hooks";
import { useDataStore } from "@/lib/store/data-store";

type PickState =
  | { kind: "product"; product: Product }
  | { kind: "loose"; ingredient: Ingredient }
  | { kind: "new"; name: string };

function AmountChips({
  chips,
  unitLabel,
  amount,
  onPick,
}: {
  chips: number[];
  unitLabel: string;
  amount: number | undefined;
  onPick: (n: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <button
          key={chip}
          type="button"
          onClick={() => onPick(chip)}
          className={cn(
            "rounded-full px-2.5 py-1 text-xs ring-1",
            amount === chip ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-gray-600 ring-gray-200",
          )}
        >
          {chip} {unitLabel}
        </button>
      ))}
    </div>
  );
}

export function StockFields({
  ingredient,
  storage,
  purchasedAt,
  userDays,
  expiresAt,
  onStorage,
  onPurchasedAt,
  onUserDays,
  onExpiresAt,
}: {
  ingredient?: Ingredient;
  storage: StorageType;
  purchasedAt: string;
  userDays: number | undefined;
  expiresAt: string;
  onStorage: (v: StorageType) => void;
  onPurchasedAt: (v: string) => void;
  onUserDays: (v: number | undefined) => void;
  onExpiresAt: (v: string) => void;
}) {
  const today = todayKey();
  const defaultDays = defaultShelfLifeDays(ingredient, storage);
  const shelfPreview = useMemo(
    () => resolveShelfLifeDays({ ingredient, storage, userDays }),
    [ingredient, storage, userDays],
  );
  const syncExpiry = (pAt: string, days: number | undefined, def: number) => {
    onExpiresAt(addDaysKey(pAt, days ?? def));
  };
  return (
    <>
      <Field label="存放方式">
        <Select
          value={storage}
          onChange={(e) => {
            const next = e.target.value as StorageType;
            onStorage(next);
            onUserDays(undefined);
            syncExpiry(purchasedAt, undefined, defaultShelfLifeDays(ingredient, next));
          }}
        >
          {Object.entries(STORAGE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="购买日期">
        <Input
          type="date"
          value={purchasedAt}
          onChange={(e) => {
            const pAt = e.target.value;
            onPurchasedAt(pAt);
            syncExpiry(pAt, userDays, defaultDays);
          }}
        />
      </Field>
      <Field label="保质期（天）" hint={tierDefaultHint(shelfPreview.tier, defaultDays)} className="sm:col-span-2">
        <NumberInput
          value={userDays}
          onChange={(v) => {
            const next = v !== undefined && v >= 1 ? Math.round(v) : undefined;
            onUserDays(next);
            syncExpiry(purchasedAt, next, defaultDays);
          }}
          placeholder={`默认 ${defaultDays} 天`}
        />
        {shelfPreview.warnings.map((w) => (
          <p key={w} className="mt-1.5 text-xs text-amber-800">
            {w}
          </p>
        ))}
      </Field>
      <Field
        label="到期日期"
        hint={`剩余 ${diffDays(expiresAt, today)} 天；改日期会同步上面的天数`}
        className="sm:col-span-2"
      >
        <Input
          type="date"
          value={expiresAt}
          onChange={(e) => {
            const next = e.target.value;
            onExpiresAt(next);
            onUserDays(Math.max(1, diffDays(next, purchasedAt)));
          }}
        />
      </Field>
    </>
  );
}

export function AddItemPanel({
  mode,
  tripId,
  editingLot,
  embedded,
  onClose,
  onAdded,
}: {
  mode: "shopping" | "inventory";
  tripId?: string;
  editingLot?: InventoryItem | null;
  embedded?: boolean;
  onClose?: () => void;
  onAdded?: () => void;
}) {
  const catalog = useDataStore((s) => s.data.products);
  const ingredients = useDataStore((s) => s.data.ingredients);
  const ing = useIngredientMap();
  const today = todayKey();

  const existingProduct = editingLot?.productId ? catalog.find((p) => p.id === editingLot.productId) : undefined;
  const existingIngredient = editingLot?.ingredientId
    ? ingredients.find((i) => i.id === editingLot.ingredientId)
    : existingProduct?.ingredientId
      ? ingredients.find((i) => i.id === existingProduct.ingredientId)
      : undefined;

  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Omit<Product, "updatedAt"> | undefined>();
  const [pick, setPick] = useState<PickState | undefined>(() => {
    if (!editingLot) return undefined;
    if (existingProduct) return { kind: "product", product: existingProduct };
    if (existingIngredient) return { kind: "loose", ingredient: existingIngredient };
    return undefined;
  });
  const [busy, setBusy] = useState(false);

  const product = pick?.kind === "product" ? pick.product : pick?.kind === "new" ? draft : undefined;
  const ingredient = pick?.kind === "loose" ? pick.ingredient : product?.ingredientId ? ing.get(product.ingredientId) : existingIngredient;
  const style = serveStyle(product, ingredient);
  const shoppingProduct = mode === "shopping" && pick && pick.kind !== "loose";
  const buyUnit = shoppingProduct ? buyQtyUnitLabel(product) : style.unitLabel;
  const parsedQuery = useMemo(() => parseStockQuery(query), [query]);
  const catalogQuery = mode === "inventory" ? parsedQuery.nameQuery || (parsedQuery.amount ? "" : query) : query;
  const initialStockUnit =
    mode === "inventory" ? preferredStockUnit(product, ingredient, editingLot?.quantityG) : "g";
  const defaultAmount = shoppingProduct
    ? 1
    : mode === "inventory"
      ? editingLot
        ? fromStockGrams(editingLot.quantityG, initialStockUnit, product, ingredient)
        : defaultStockAmount(initialStockUnit, product, ingredient)
      : editingLot
        ? style.fromGrams(editingLot.quantityG)
        : product && productWholePackOnly(product) && product.packG
          ? style.fromGrams(product.packG)
          : style.defaultAmount;
  const [amount, setAmount] = useState<number | undefined>(defaultAmount);
  const [stockUnit, setStockUnit] = useState<StockUnit>(initialStockUnit);
  const [storage, setStorage] = useState<StorageType>(editingLot?.storage ?? ingredient?.storage ?? "fridge");
  const [purchasedAt, setPurchasedAt] = useState(editingLot?.purchasedAt ?? today);
  const [userDays, setUserDays] = useState<number | undefined>(() => (editingLot ? shelfLifeDaysFromLot(editingLot) : undefined));
  const [expiresAt, setExpiresAt] = useState(
    () =>
      editingLot?.expiresAt ??
      addDaysKey(editingLot?.purchasedAt ?? today, editingLot ? shelfLifeDaysFromLot(editingLot) : defaultShelfLifeDays(ingredient, storage)),
  );

  const searchText = catalogQuery.trim();
  const productHits = searchText ? searchProducts(catalog, searchText).slice(0, 6) : sortCatalog(catalog).slice(0, 6);
  const ingredientHits = searchText ? searchIngredients(ingredients, searchText).slice(0, 6) : ingredients.slice(0, 0);
  const exactProduct = searchText ? searchProducts(catalog, searchText).find((p) => p.name === searchText) : undefined;
  const showNew = Boolean(searchText) && !exactProduct;
  const stockUnits = mode === "inventory" ? availableStockUnits(product, ingredient) : [];
  const gramsForSave =
    mode === "inventory" ? toStockGrams(amount ?? 0, stockUnit, product, ingredient) : amount && amount > 0 ? style.toGrams(amount) : 0;

  const applyPick = (next: PickState) => {
    setPick(next);
    const made = next.kind === "new" ? draftProductFromName(next.name) : undefined;
    setDraft(made);
    const p = next.kind === "product" ? next.product : made;
    const ingr = next.kind === "loose" ? next.ingredient : p?.ingredientId ? ing.get(p.ingredientId) : undefined;
    const nextStyle = serveStyle(p, ingr);
    if (mode === "shopping" && next.kind !== "loose") {
      setAmount(1);
    } else if (mode === "inventory") {
      const applied = applyParsedStockAmount(parsedQuery, p, ingr);
      if (applied) {
        setStockUnit(applied.unit);
        setAmount(applied.amount);
      } else {
        const unit = preferredStockUnit(p, ingr);
        setStockUnit(unit);
        setAmount(defaultStockAmount(unit, p, ingr));
      }
    } else {
      setAmount(p && productWholePackOnly(p) && p.packG ? nextStyle.fromGrams(p.packG) : nextStyle.defaultAmount);
    }
    const st = ingr?.storage ?? "fridge";
    setStorage(st);
    setUserDays(undefined);
    setExpiresAt(addDaysKey(purchasedAt, defaultShelfLifeDays(ingr, st)));
  };

  const switchStockUnit = (next: StockUnit) => {
    const grams = toStockGrams(amount ?? 0, stockUnit, product, ingredient);
    setStockUnit(next);
    if (grams > 0) setAmount(fromStockGrams(grams, next, product, ingredient));
    else setAmount(defaultStockAmount(next, product, ingredient));
  };

  const grams = shoppingProduct ? 0 : gramsForSave;
  const buyQty = shoppingProduct ? Math.max(1, Math.round(amount ?? 1)) : 1;
  const canSave =
    Boolean(pick) && (shoppingProduct ? buyQty > 0 : grams > 0) && (pick?.kind !== "new" || Boolean(query.trim() || pick.name));

  const reset = () => {
    setPick(undefined);
    setDraft(undefined);
    setQuery("");
    setAmount(undefined);
    setStockUnit("g");
  };

  const save = async () => {
    if (!pick || !canSave) return;
    setBusy(true);
    try {
      if (mode === "shopping") {
        if (pick.kind === "loose") {
          await addLooseToList(pick.ingredient.id, style.toGrams(amount ?? style.defaultAmount), tripId);
        } else {
          const body = pick.kind === "product" ? pick.product : (draft ?? draftProductFromName(pick.name));
          await addProductToList(body, tripId, buyQty);
        }
        reset();
        onAdded?.();
        return;
      }
      const qtyG = mode === "inventory" ? gramsForSave : style.toGrams(amount ?? style.defaultAmount);
      if (pick.kind === "loose") {
        await saveInventoryLot({
          id: editingLot?.id,
          ingredientId: pick.ingredient.id,
          quantityG: qtyG,
          purchasedAt,
          shelfLifeDays: userDays,
          expiresAt,
          storage,
          sourceTripId: editingLot?.sourceTripId,
        });
      } else {
        const body =
          pick.kind === "product"
            ? pick.product
            : { ...(draft ?? draftProductFromName(pick.name)), id: existingProduct?.id ?? generateId() };
        await saveInventoryLot({
          id: editingLot?.id,
          product: {
            id: body.id,
            name: body.name,
            image: body.image,
            productPhotos: body.productPhotos,
            ingredientId: body.ingredientId,
            packG: body.packG,
            packUnit: body.packUnit,
            packPurchaseUnit: body.packPurchaseUnit,
            buyMode: body.buyMode,
            countUnit: body.countUnit,
            countWeightG: body.countWeightG,
            piecesPerPack: body.piecesPerPack,
            portionStyle: body.portionStyle,
            price: body.price,
            store: body.store,
            repeat: body.repeat ?? true,
            lastBoughtAt: body.lastBoughtAt,
            boughtCount: body.boughtCount ?? 0,
            imageRev: body.imageRev ?? 0,
            imageSyncedRev: body.imageSyncedRev,
          },
          ingredientId: body.ingredientId,
          quantityG: qtyG,
          packG: body.packG,
          purchasedAt,
          shelfLifeDays: userDays,
          expiresAt,
          storage,
          sourceTripId: editingLot?.sourceTripId,
        });
      }
      onAdded?.();
      onClose?.();
    } finally {
      setBusy(false);
    }
  };

  const actionLabel = mode === "shopping" ? "加入清单" : "保存";

  return (
    <div>
      {!embedded && <p className="mb-3 text-sm text-gray-500">{mode === "shopping" ? "搜已有商品、散装食材，或输入新名字。" : "记的是买回来的那件商品或散装食材，和采购清单同一套。"}</p>}
      {!editingLot && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={query}
              placeholder={mode === "inventory" ? "搜名称，也可写 鸡胸 1.5kg / 牛奶 2瓶" : "搜商品、散装食材，或输入新名字"}
              className="min-w-0 flex-1"
              onChange={(e) => {
                setQuery(e.target.value);
                if (pick) setPick(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !query.trim()) return;
                const name = (mode === "inventory" ? parsedQuery.nameQuery : query).trim() || query.trim();
                if (productHits[0]) applyPick({ kind: "product", product: productHits[0] });
                else if (ingredientHits[0]) applyPick({ kind: "loose", ingredient: ingredientHits[0] });
                else applyPick({ kind: "new", name });
              }}
            />
          </div>
          {mode === "inventory" && parsedQuery.amount && parsedQuery.unit && !pick && (
            <p className="mt-2 text-xs text-brand-700">
              识别到 {parsedQuery.amount} {parsedQuery.unitToken ?? parsedQuery.unit}，选中商品后会填进数量
            </p>
          )}
          {!pick && (
            <div className="mt-3 space-y-3">
              {productHits.length > 0 && (
                <section>
                  <h3 className="text-xs font-medium text-gray-500">{searchText ? "我的商品" : "最近 / 常买"}</h3>
                  <ul className="mt-1 divide-y divide-gray-50 rounded-xl ring-1 ring-gray-100">
                    {productHits.map((p) => (
                      <li key={p.id}>
                        <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => applyPick({ kind: "product", product: p })}>
                          <ProductPhotoPreview product={p} name={p.name} size="sm" />
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {ingredientHits.length > 0 && (
                <section>
                  <h3 className="text-xs font-medium text-gray-500">散装 · 食材库</h3>
                  <ul className="mt-1 divide-y divide-gray-50 rounded-xl ring-1 ring-gray-100">
                    {ingredientHits.map((i) => (
                      <li key={i.id}>
                        <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => applyPick({ kind: "loose", ingredient: i })}>
                          <span>
                            {i.name}
                            <span className="ml-2 text-xs text-gray-400">{CATEGORY_LABEL[i.category]}</span>
                          </span>
                          <Badge className="bg-sky-50 text-sky-700 ring-sky-100">散装</Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {showNew && (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ring-1 ring-gray-100 hover:bg-gray-50"
                  onClick={() => applyPick({ kind: "new", name: searchText })}
                >
                  <Plus size={16} className="text-brand-600" />
                  新建「{searchText}」
                </button>
              )}
            </div>
          )}
        </>
      )}

      {pick && (
        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-2">
            {pick.kind === "product" ? (
              <ProductPhotoPreview product={pick.product} name={pick.product.name} size="sm" />
            ) : pick.kind === "loose" ? (
              <Badge className="bg-sky-50 text-sky-700 ring-sky-100">散装</Badge>
            ) : (
              <Badge className="bg-gray-50 text-gray-600 ring-gray-100">新商品</Badge>
            )}
            <div className="min-w-0 flex-1 font-medium">
              {pick.kind === "product" ? pick.product.name : pick.kind === "loose" ? pick.ingredient.name : pick.name}
            </div>
            {!editingLot && (
              <button type="button" className="text-xs text-gray-400 hover:text-gray-700" onClick={reset}>
                重选
              </button>
            )}
          </div>
          {mode === "inventory" ? (
            <Field
              label="入库数量"
              hint={amount && amount > 0 ? stockConvertHint(amount, stockUnit, product, ingredient) : "可按包装、千克或个数填，会自动换算"}
            >
              {stockUnits.length > 1 && (
                <Segmented
                  className="mb-2 flex-wrap"
                  value={stockUnit}
                  onChange={switchStockUnit}
                  options={stockUnits.map((u) => ({ value: u, label: stockUnitLabel(u, product, ingredient) }))}
                />
              )}
              <AmountChips
                chips={stockUnitChips(stockUnit)}
                unitLabel={stockUnitLabel(stockUnit, product, ingredient)}
                amount={amount}
                onPick={setAmount}
              />
              <NumberInput
                value={amount}
                onChange={setAmount}
                className="mt-2"
                min={0}
                step={stockUnit === "kg" || stockUnit === "l" ? 0.1 : 1}
              />
            </Field>
          ) : (
            <Field label={mode === "shopping" && pick.kind !== "loose" ? `买几${buyUnit}` : `数量（${style.unitLabel}）`} hint={shoppingProduct ? undefined : style.hint}>
              <AmountChips
                chips={shoppingProduct ? [1, 2, 3, 4] : style.chips}
                unitLabel={shoppingProduct ? buyUnit : style.unitLabel}
                amount={amount}
                onPick={setAmount}
              />
              <NumberInput value={amount} onChange={setAmount} className="mt-2" />
            </Field>
          )}
          {mode === "inventory" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StockFields
                ingredient={ingredient}
                storage={storage}
                purchasedAt={purchasedAt}
                userDays={userDays}
                expiresAt={expiresAt}
                onStorage={setStorage}
                onPurchasedAt={setPurchasedAt}
                onUserDays={setUserDays}
                onExpiresAt={setExpiresAt}
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            {onClose && (
              <Button variant="ghost" onClick={onClose}>
                取消
              </Button>
            )}
            <Button disabled={busy || !canSave} onClick={() => void save()}>
              {actionLabel}
            </Button>
          </div>
        </div>
      )}
      {!pick && !embedded && mode === "inventory" && onClose && (
        <div className="mt-4 flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
        </div>
      )}
    </div>
  );
}
