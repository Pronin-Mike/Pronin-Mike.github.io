import { fridgeKey, round3 } from './availability';
import { getExpiryStatus } from './shelfLife';
import type { FridgeItem } from './types';

export interface ShoppingItem {
  id: string;
  name: string;
  unit: string;
  amount: number;
  bought: boolean;
}

/** Stored amounts are the full recipe demand; subtract stock only when displaying. */
export function shoppingShortages(items: ShoppingItem[], fridge: FridgeItem[]): ShoppingItem[] {
  const stock = new Map<string, number>();
  for (const product of fridge) {
    if (getExpiryStatus(product.expiresAt) === 'expired') continue;
    const key = fridgeKey(product.name, product.unit);
    stock.set(key, round3((stock.get(key) ?? 0) + product.amount));
  }
  return items.flatMap((item) => {
    if (item.bought) return [{ ...item }];
    const key = fridgeKey(item.name, item.unit);
    const have = stock.get(key) ?? 0;
    const amount = round3(Math.max(0, item.amount - have));
    stock.set(key, round3(Math.max(0, have - item.amount)));
    return amount > 0 ? [{ ...item, amount }] : [];
  });
}
