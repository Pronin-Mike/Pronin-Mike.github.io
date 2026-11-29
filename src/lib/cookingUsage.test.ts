import { describe, expect, it } from 'vitest';
import { defaultUsage, evaluateUsage, parseUsageAmount } from './cookingUsage';
import { indexFridge } from './availability';
import { dishCost } from './pricing';
import type { Dish } from './types';

const dish: Dish = { id: 'd', title: 'Суп', sectionId: 'lunch', notes: '', steps: [], timeMin: null,
  ingredients: [{ name: 'Курица', amount: 500, unit: 'г', sortOrder: 0 }, { name: 'Вода', amount: 1000, unit: 'мл', sortOrder: 1 }] };
const fridge = indexFridge([{ id: 'p', name: 'Курица', amount: 1000, unit: 'г', expiresAt: null, updatedAt: null, totalCost: 400, pricedAmount: 1000 },
  { id: 'w', name: 'Вода', amount: 2000, unit: 'мл', expiresAt: null, updatedAt: null }]);

describe('actual cooking usage', () => {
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
