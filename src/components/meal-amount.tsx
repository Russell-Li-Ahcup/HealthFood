import type { Ingredient, Product, RecipeItem } from "@/lib/schema/data";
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

export function DishItemLines({
  items,
  ingredients,
  products,
  muted,
  className,
}: {
  items: RecipeItem[];
  ingredients: Map<string, Ingredient>;
  products: Map<string, Product>;
  muted?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul className={cn("space-y-0.5", className)}>
      {items.map((item) => {
        const product = item.productId ? products.get(item.productId) : undefined;
        const ingredient = ingredients.get(item.ingredientId);
        const name = product?.name ?? ingredient?.name ?? "原料";
        return (
          <li key={`${item.productId ?? ""}-${item.ingredientId}-${item.grams}`} className="flex items-baseline justify-between gap-2 text-xs leading-snug">
            <span className={cn("min-w-0 truncate", muted ? "text-gray-500" : "text-gray-600")}>{name}</span>
            <span className="shrink-0">
              <MealAmountText grams={item.grams} product={product} ingredient={ingredient} prominent />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
