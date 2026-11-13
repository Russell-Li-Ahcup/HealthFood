import type { Ingredient, Product, RecipeItem } from "@/lib/schema/data";
import type { MealEntry } from "@/lib/schema/data";
import { formatMealAmountInline, mealAmountDisplay, serveStyle } from "@/lib/food/serve";
import { cn } from "./ui";

export function MealAmountText({
  grams,
  product,
  ingredient,
  prominent = true,
  className,
}: {
  grams: number;
  product?: Product;
  ingredient?: Ingredient;
  prominent?: boolean;
  className?: string;
}) {
  const style = serveStyle(product, ingredient);
  const d = mealAmountDisplay(grams, style);
  if (!d.obvious || !prominent) {
    return <span className={cn("tabular-nums text-gray-500", className)}>{d.grams}</span>;
  }
  return (
    <span className={cn("tabular-nums", className)}>
      <span className="font-semibold text-gray-800">{d.obvious}</span>
      <span className="text-gray-400"> · {d.grams}</span>
    </span>
  );
}

export function mealItemRows(entry: MealEntry): { dishName?: string; scale?: number; items: RecipeItem[] }[] {
  if (entry.dishes?.length) {
    return entry.dishes
      .filter((d) => d.items.length > 0)
      .map((d) => ({
        dishName: entry.dishes!.length > 1 ? d.name : undefined,
        scale: d.scale !== 1 ? d.scale : undefined,
        items: d.items,
      }));
  }
  if (entry.items.length > 0) {
    return [{ scale: entry.scale !== 1 ? entry.scale : undefined, items: entry.items }];
  }
  return [];
}

export function mealIngredientsTitle(
  items: RecipeItem[],
  getIngredient: (id: string) => Ingredient | undefined,
  getProduct: (id?: string) => Product | undefined,
): string {
  return items
    .map((i) => {
      const product = getProduct(i.productId);
      const ingredient = getIngredient(i.ingredientId);
      const name = product?.name ?? ingredient?.name ?? "原料";
      return `${name} ${formatMealAmountInline(i.grams, serveStyle(product, ingredient))}`;
    })
    .join("、");
}

export function MealIngredientLines({
  entry,
  ingredients,
  products,
  compact,
  muted,
  className,
}: {
  entry: MealEntry;
  ingredients: Map<string, Ingredient>;
  products: Map<string, Product>;
  compact?: boolean;
  muted?: boolean;
  className?: string;
}) {
  const rows = mealItemRows(entry);
  if (rows.length === 0) return null;

  const flat: { item: RecipeItem; dishName?: string; dishScale?: number }[] = [];
  for (const row of rows) {
    for (const item of row.items) {
      flat.push({ item, dishName: row.dishName, dishScale: row.scale });
    }
  }
  const limit = compact ? 6 : 24;
  const clipped = flat.length > limit;

  return (
    <ul className={cn("space-y-0.5", className)}>
      {flat.slice(0, limit).map(({ item, dishName, dishScale }) => {
        const product = item.productId ? products.get(item.productId) : undefined;
        const ingredient = ingredients.get(item.ingredientId);
        const name = product?.name ?? ingredient?.name ?? "原料";
        const key = `${dishName ?? ""}-${item.productId ?? ""}-${item.ingredientId}-${item.grams}`;
        return (
          <li key={key} className={cn("flex items-baseline justify-between gap-2 leading-snug", compact ? "text-[11px]" : "text-xs")}>
            <span className={cn("min-w-0 truncate", muted ? "text-gray-500" : "text-gray-600")}>
              {dishName && <span className="text-gray-400">{dishName} · </span>}
              {name}
            </span>
            <span className="shrink-0">
              <MealAmountText grams={item.grams} product={product} ingredient={ingredient} prominent />
              {dishScale !== undefined && dishScale !== 1 && (
                <span className="ml-1 text-[10px] text-gray-400">({dishScale} 份)</span>
              )}
            </span>
          </li>
        );
      })}
      {clipped && <li className={cn("text-gray-400", compact ? "text-[10px]" : "text-xs")}>还有 {flat.length - limit} 项…</li>}
    </ul>
  );
}
