import { checkDish, fridgeKey, round3 } from './availability';
import type { Dish, FridgeItem } from './types';
import { getExpiryStatus } from './shelfLife';
import { dishCost, ingredientCost, roundMoney, type CostEstimate } from './pricing';

export interface CookingUsage { amount: string; used: boolean; productId?: string }
export interface CookUsageInput { index: number; ingredient_id?: string; name: string; unit: string; recipe_amount: number; amount: number; product_id?: string }

export function cookingProducts(name: string, unit: string, fridge: FridgeItem[]): FridgeItem[] {
  return fridge.filter(item => fridgeKey(item.name, item.unit) === fridgeKey(name, unit)
    && item.amount > 0 && getExpiryStatus(item.expiresAt) !== 'expired')
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id));
}

export function selectedCookingProduct(name: string, unit: string, usage: CookingUsage, fridge: FridgeItem[]): FridgeItem | undefined {
  const candidates = cookingProducts(name, unit, fridge);
  return usage.productId ? candidates.find(item => item.id === usage.productId)
    : candidates.length === 1 ? candidates[0] : undefined;
}

export function defaultUsage(dish: Dish): CookingUsage[] {
  return dish.ingredients.map(item => ({ amount: String(item.amount), used: true }));
}

export function parseUsageAmount(value: string): number {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) return NaN;
  return Number(value.trim().replace(',', '.'));
}

export function evaluateUsage(dish: Dish, usage: CookingUsage[], fridge: Map<string, FridgeItem>, products?: FridgeItem[]) {
  const selected = dish.ingredients.map((item, index) => products
    ? selectedCookingProduct(item.name, item.unit, usage[index], products) : undefined);
  const payload: CookUsageInput[] = dish.ingredients.map((_, index) => ({
    ...(selected[index] ? { product_id: selected[index]!.id } : {}),
    index, ingredient_id: dish.ingredients[index].id, name: dish.ingredients[index].name, unit: dish.ingredients[index].unit, recipe_amount: dish.ingredients[index].amount, amount: usage[index]?.used ? parseUsageAmount(usage[index].amount) : 0
  }));
  const totals = new Map<string, number>();
  payload.forEach(({ index, amount }) => {
    const ingredient = dish.ingredients[index];
    const key = products ? selected[index]?.id ?? `missing-${index}` : fridgeKey(ingredient.name, ingredient.unit);
    totals.set(key, round3((totals.get(key) ?? 0) + amount));
  });
  const errors = payload.map(({ index, amount }) => {
    if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) return 'Введите неотрицательное число, не более 2 знаков после запятой.';
    if (amount === 0) return '';
    const ingredient = dish.ingredients[index];
    if (products) {
      const product = selected[index];
      if (!product) {
        if (usage[index].productId) return 'Выбранный продукт больше недоступен. Выберите другой.';
        if (!cookingProducts(ingredient.name, ingredient.unit, products).length) {
          const missing = checkDish({ ...dish, ingredients: [ingredient] }, fridge).missing[0];
          if (missing?.reason === 'expired') return 'Продукт просрочен.';
          if (missing?.reason === 'unit') return 'Несовместимая единица измерения.';
          return `Недостаточно: доступно 0 ${ingredient.unit}, требуется ${amount} ${ingredient.unit}.`;
        }
        return 'Выберите продукт из холодильника.';
      }
      const need = totals.get(product.id)!;
      return product.amount + 1e-9 < need ? `Недостаточно: доступно ${product.amount} ${ingredient.unit}, требуется ${need} ${ingredient.unit}.` : '';
    }
    const need = totals.get(fridgeKey(ingredient.name, ingredient.unit))!;
    const missing = checkDish({ ...dish, ingredients: [{ ...ingredient, amount: need }] }, fridge).missing[0];
    if (!missing) return '';
    if (missing.reason === 'expired') return 'Продукт просрочен.';
    if (missing.reason === 'unit') return 'Несовместимая единица измерения.';
    return `Недостаточно: доступно ${missing.have} ${ingredient.unit}, требуется ${need} ${ingredient.unit}.`;
  });
  const actualDish = { ...dish, ingredients: dish.ingredients.flatMap((item, index) =>
    payload[index].amount > 0 && Number.isFinite(payload[index].amount) ? [{ ...item, amount: payload[index].amount }] : []) };
  let cost: CostEstimate = dishCost(actualDish, fridge);
  if (products) {
    const estimates = payload.flatMap((item, index) => item.amount > 0 && selected[index]
      ? [ingredientCost({ ...dish.ingredients[index], amount: item.amount }, new Map([[fridgeKey(item.name, item.unit), selected[index]!]]))] : []);
    const knownCost = roundMoney(estimates.reduce((sum, item) => sum + item.knownCost, 0));
    cost = { knownCost, status: estimates.every(item => item.status === 'exact') ? 'exact' : knownCost > 0 ? 'partial' : 'unknown' };
  }
  return { payload, errors, actualDish, cost, selected, count: actualDish.ingredients.length, valid: errors.every(error => !error) };
}
