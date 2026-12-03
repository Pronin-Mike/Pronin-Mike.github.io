import { describe, expect, it } from 'vitest';
import { parseDishesCSV, dishesCsvTemplate } from './csv';
import { validateDishInput } from './validation';
describe('category CSV compatibility', () => {
  it('reads multi-value category columns and preserves more than three categories', () => {
    const r = parseDishesCSV(
      'title,section,ingredients,time,meal_ids,dish_types\nСуп,lunch,картофель|100|г,30,lunch|dinner|snack,Суп|Основное блюдо'
    );
    expect(r.errors).toEqual([]);
    expect(r.items[0].dish.mealIds).toEqual(['lunch', 'dinner', 'snack']);
    expect(r.items[0].dish.dishTypes).toEqual(['Суп', 'Основное блюдо']);
  });
  it('classifies legacy recipes without columns', () => {
    const r = parseDishesCSV(
      'title,section,ingredients\nОмлет,breakfast,яйцо|2|шт'
    );
    expect(r.items[0].dish.dishTypes).toEqual(['Блюдо из яиц']);
    expect(r.items[0].dish.mealIds).toContain('breakfast');
  });
  it('template contains valid examples with both category groups', () => {
    const r = parseDishesCSV(dishesCsvTemplate());
    expect(r.errors).toEqual([]);
    expect(r.items).toHaveLength(2);
    for (const { dish } of r.items) {
      expect(dish.mealIds?.length).toBeGreaterThan(0);
      expect(dish.dishTypes?.length).toBeGreaterThan(0);
    }
  });
  it('rejects explicit empty groups and unknown category values', () => {
    const d = parseDishesCSV(dishesCsvTemplate()).items[0].dish;
    expect(
      validateDishInput({ ...d, mealIds: [], dishTypes: [] }).errors
    ).toContain('Выберите минимум один тип блюда.');
    expect(validateDishInput({ ...d, dishTypes: ['Быстрое'] }).ok).toBe(false);
  });
});
