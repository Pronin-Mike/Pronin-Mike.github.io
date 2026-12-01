import { describe, expect, it } from 'vitest';
import { defaultUsage, evaluateUsage, parseUsageAmount } from './cookingUsage';
import { indexFridge } from './availability';
import { dishCost } from './pricing';
import type { Dish, FridgeItem } from './types';

const dish: Dish = { id: 'd', title: 'Суп', sectionId: 'lunch', notes: '', steps: [], timeMin: null,
  ingredients: [{ name: 'Курица', amount: 500, unit: 'г', sortOrder: 0 }, { name: 'Вода', amount: 1000, unit: 'мл', sortOrder: 1 }] };
const fridge = indexFridge([{ id: 'p', name: 'Курица', amount: 1000, unit: 'г', expiresAt: null, updatedAt: null, totalCost: 400, pricedAmount: 1000 },
  { id: 'w', name: 'Вода', amount: 2000, unit: 'мл', expiresAt: null, updatedAt: null }]);

describe('actual cooking usage', () => {
  it('requires an explicit variant, prices it and retains the selection in the payload', () => {
    const recipe = { ...dish, ingredients: [{ ...dish.ingredients[0], name: 'Фарш мясной', amount: 100 }] };
    const products: FridgeItem[] = [
      { id: 'pork', name: 'Свинина фарш', amount: 300, unit: 'г', expiresAt: null, updatedAt: null, totalCost: 150, pricedAmount: 300 },
      { id: 'chicken', name: 'Фарш куриный', amount: 200, unit: 'г', expiresAt: null, updatedAt: null, totalCost: 60, pricedAmount: 200 }
    ];
    const usage = defaultUsage(recipe);
    expect(evaluateUsage(recipe, usage, indexFridge(products), products).errors[0]).toContain('Выберите');
    usage[0].productId = 'chicken';
    const actual = evaluateUsage(recipe, usage, indexFridge(products), products);
    expect(actual).toMatchObject({ valid: true, cost: { knownCost: 30, status: 'exact' } });
    expect(actual.payload[0]).toMatchObject({ product_id: 'chicken', name: 'Фарш мясной', amount: 100 });
    usage[0].productId = 'missing';
    expect(evaluateUsage(recipe, usage, indexFridge(products), products).valid).toBe(false);
    usage[0].used = false;
    expect(evaluateUsage(recipe, usage, indexFridge(products), products).valid).toBe(true);
  });

  it('aggregates consumption of a selected product across recipe rows', () => {
    const recipe = { ...dish, ingredients: [dish.ingredients[0], { ...dish.ingredients[0], amount: 600 }] };
    const products = [...fridge.values()];
    expect(evaluateUsage(recipe, defaultUsage(recipe), fridge, products).valid).toBe(false);
  });
  it.each([300, 500, 700])('uses actual %s without changing recipe', amount => {
    const usage = defaultUsage(dish); usage[0].amount = String(amount); usage[1].used = false;
    const result = evaluateUsage(dish, usage, fridge);
    expect(result.valid).toBe(true);
    expect(result.payload[0].amount).toBe(amount);
    expect(dishCost(result.actualDish, fridge).knownCost).toBe(amount * .4);
    expect(dish.ingredients[0].amount).toBe(500);
  });
  it('excludes multiple ingredients and allows zero', () => {
    const usage = defaultUsage(dish); usage[0].amount = '0'; usage[1].used = false;
    expect(evaluateUsage(dish, usage, fridge)).toMatchObject({ valid: true, count: 0 });
  });
  it.each(['-1', '', 'NaN', 'Infinity', '1e3', '1.001', '10000001'])('rejects invalid %s', amount => {
    const usage = defaultUsage(dish); usage[0].amount = amount;
    expect(evaluateUsage(dish, usage, fridge).valid).toBe(false);
  });
  it('rejects excessive, missing, expired and incompatible stock', () => {
    const usage = defaultUsage(dish); usage[0].amount = '1001';
    expect(evaluateUsage(dish, usage, fridge).errors[0]).toContain('Недостаточно');
    expect(evaluateUsage(dish, defaultUsage(dish), new Map()).valid).toBe(false);
    const wrongUnit = indexFridge([{ id: 'p', name: 'Курица', amount: 1000, unit: 'мл', expiresAt: null, updatedAt: null }]);
    expect(evaluateUsage(dish, defaultUsage(dish), wrongUnit).errors[0]).toContain('единица');
    const expired = new Map(fridge); expired.set('курица|г', { ...fridge.get('курица|г')!, expiresAt: '2000-01-01' });
    expect(evaluateUsage(dish, defaultUsage(dish), expired).errors[0]).toContain('просрочен');
  });
  it('aggregates duplicate recipe quantities for validation', () => {
    const duplicate = { ...dish, ingredients: [dish.ingredients[0], { ...dish.ingredients[0], amount: 600 }] };
    expect(evaluateUsage(duplicate, defaultUsage(duplicate), fridge).valid).toBe(false);
  });
  it('keeps unknown costs unknown and parses decimal comma in base units', () => {
    expect(dishCost(evaluateUsage(dish, defaultUsage(dish), fridge).actualDish, fridge).status).toBe('partial');
    expect(parseUsageAmount('1,12')).toBe(1.12);
  });
});
