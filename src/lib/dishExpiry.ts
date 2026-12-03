import { checkDish, fridgeKey, ingredientNameKey } from './availability';
import { daysUntil, getExpiryStatus } from './shelfLife';
import { isUnit } from './types';
import type { Availability, Dish, FridgeItem } from './types';

export type DishExpiryStatus = 'expired' | 'today' | 'soon' | 'none';

/** Shared urgency rule. Pass raw batches so an aggregate cannot hide a closer expiry. */
export function getRecipeUrgency(
  dish: Dish,
  fridge: FridgeItem[],
  availability: Availability = checkDish(dish, fridge)
): { name: string; days: number } | null {
  const keys = new Set(
    dish.ingredients
      .filter((i) => i.amount > 0 && isUnit(i.unit))
      .map((i) => fridgeKey(i.name, i.unit))
  );
  return availability.missing.length <= 2
    ? (fridge
        .filter((p) => p.amount > 0 && keys.has(fridgeKey(p.name, p.unit)))
        .map((p) => ({
          name: ingredientNameKey(p.name),
          days: p.expiresAt ? (daysUntil(p.expiresAt) ?? Infinity) : Infinity
        }))
        .filter((p) => p.days >= 0 && p.days <= 3)
        .sort(
          (a, b) => a.days - b.days || a.name.localeCompare(b.name, 'ru')
        )[0] ?? null)
    : null;
}

/** Compatibility helper; the catalog uses raw batches through getRecipeUrgency. */
export function getDishExpiryStatus(
  dish: Dish,
  fridgeIndex: Map<string, FridgeItem>
): DishExpiryStatus {
  const urgency = getRecipeUrgency(dish, [...fridgeIndex.values()]);
  if (urgency) return urgency.days === 0 ? 'today' : 'soon';
  const keys = new Set(dish.ingredients.map((i) => fridgeKey(i.name, i.unit)));
  return [...fridgeIndex.values()].some(
    (p) =>
      keys.has(fridgeKey(p.name, p.unit)) &&
      getExpiryStatus(p.expiresAt) === 'expired'
  )
    ? 'expired'
    : 'none';
}

/** Legacy status order; full catalog sorting lives in recipeCatalog. */
export function dishExpirySortRank(status: DishExpiryStatus): number {
  return { today: 0, soon: 1, none: 2, expired: 3 }[status];
}
