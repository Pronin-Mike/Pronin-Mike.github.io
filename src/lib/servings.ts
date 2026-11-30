import type { Dish } from './types';
import { round3 } from './availability';

export function parseServings(value: string | null): number {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 1 && count <= 100 ? count : 1;
}

export function scaleDish(dish: Dish, servings: number): Dish {
  return { ...dish, ingredients: dish.ingredients.map((ingredient) => ({
    ...ingredient, amount: round3(ingredient.amount * servings)
  })) };
}
