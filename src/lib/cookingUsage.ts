import { checkDish, fridgeKey, round3 } from './availability';
import type { Dish, FridgeItem } from './types';

export interface CookingUsage { amount: string; used: boolean }
export interface CookUsageInput { index: number; ingredient_id?: string; name: string; unit: string; recipe_amount: number; amount: number }

export function defaultUsage(dish: Dish): CookingUsage[] {
  return dish.ingredients.map(item => ({ amount: String(item.amount), used: true }));
}

export function parseUsageAmount(value: string): number {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) return NaN;
  return Number(value.trim().replace(',', '.'));
}

export function evaluateUsage(dish: Dish, usage: CookingUsage[], fridge: Map<string, FridgeItem>) {
  const payload = dish.ingredients.map((_, index) => ({
    index, ingredient_id: dish.ingredients[index].id, name: dish.ingredients[index].name, unit: dish.ingredients[index].unit, recipe_amount: dish.ingredients[index].amount, amount: usage[index]?.used ? parseUsageAmount(usage[index].amount) : 0
  }));
  const totals = new Map<string, number>();
  payload.forEach(({ index, amount }) => {
    const ingredient = dish.ingredients[index];
    const key = fridgeKey(ingredient.name, ingredient.unit);
    totals.set(key, round3((totals.get(key) ?? 0) + amount));
  });
  const errors = payload.map(({ index, amount }) => {
    if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) return 'Введите неотрицательное число, не более 2 знаков после запятой.';
    if (amount === 0) return '';
    const ingredient = dish.ingredients[index];
    const need = totals.get(fridgeKey(ingredient.name, ingredient.unit))!;
    const missing = checkDish({ ...dish, ingredients: [{ ...ingredient, amount: need }] }, fridge).missing[0];
    if (!missing) return '';
    if (missing.reason === 'expired') return 'Продукт просрочен.';
    if (missing.reason === 'unit') return 'Несовместимая единица измерения.';
    return `Недостаточно: доступно ${missing.have} ${ingredient.unit}, требуется ${need} ${ingredient.unit}.`;
  });
  const actualDish = { ...dish, ingredients: dish.ingredients.flatMap((item, index) =>
    payload[index].amount > 0 && Number.isFinite(payload[index].amount) ? [{ ...item, amount: payload[index].amount }] : []) };
  return { payload, errors, actualDish, count: actualDish.ingredients.length, valid: errors.every(error => !error) };
}
