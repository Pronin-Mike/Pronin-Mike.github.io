import { describe, expect, it } from 'vitest';
import { parseServings, scaleDish } from './servings';
import { checkDish } from './availability';
import type { Dish } from './types';

const dish: Dish = {
  id: 'soup', title: 'Суп', sectionId: 'lunch', timeMin: null, steps: [], notes: '',
  ingredients: [{ name: 'Картофель', amount: 100, unit: 'г', sortOrder: 0 },
    { name: 'Молоко', amount: 0.1, unit: 'мл', sortOrder: 1 }]
};

describe('Количество порций', () => {
  it('по умолчанию одна порция, принимает только целое число от 1 до 100', () => {
    for (const value of [null, '', '0', '-1', '1.5', 'Infinity', '101', 'abc']) expect(parseServings(value)).toBe(1);
    expect(parseServings('3')).toBe(3);
    expect(parseServings('100')).toBe(100);
  });

  it('умножает ингредиенты без изменения базового рецепта и ошибок округления', () => {
    expect(scaleDish(dish, 3).ingredients.map(item => item.amount)).toEqual([300, 0.3]);
    expect(scaleDish(dish, 1)).toEqual(dish);
    expect(dish.ingredients[0].amount).toBe(100);
  });

  it('пересчитывает недостающие количества для выбранных порций', () => {
    expect(checkDish(scaleDish(dish, 4), []).missing.map(item => item.need)).toEqual([400, 0.4]);
  });
});
