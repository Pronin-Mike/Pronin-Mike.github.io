import { describe, expect, it } from 'vitest';
import { indexProductPrices, recipeCost, recipeIngredientCost, productTotalCost, addPurchase, adjustStock, consumeStock, dishCost, formatCost, ingredientCost, validStock } from './pricing';
import type { Dish, FridgeItem, ProductPrice } from './types';

const item = (patch: Partial<FridgeItem> = {}): FridgeItem => ({
  id: 'p1', name: 'мука', amount: 1000, unit: 'г', updatedAt: null, expiresAt: null,
  lastPurchasePrice: null, totalCost: 60, pricedAmount: 500, ...patch
});

describe('стоимость остатка', () => {
  it('складывает покупки по средневзвешенной модели', () => {
    expect(addPurchase({ amount: 1000, totalCost: 200, pricedAmount: 1000 }, 500, 150))
      .toEqual({ amount: 1500, totalCost: 350, pricedAmount: 1500 });
  });

  it('не считает покупку без цены бесплатной', () => {
    expect(addPurchase({ amount: 500, totalCost: 0, pricedAmount: 0 }, 500, 60))
      .toEqual({ amount: 1000, totalCost: 60, pricedAmount: 500 });
  });

  it('нулевая известная цена остаётся известной', () => {
    expect(addPurchase({ amount: 0, totalCost: 0, pricedAmount: 0 }, 2, 0))
      .toEqual({ amount: 2, totalCost: 0, pricedAmount: 2 });
  });

  it('списывает цену и оценённую долю пропорционально', () => {
    const result = consumeStock({ amount: 1000, totalCost: 60, pricedAmount: 500 }, 200);
    expect(result.consumedCost).toBe(12);
    expect(result.consumedPricedAmount).toBe(100);
    expect(result.remaining).toEqual({ amount: 800, totalCost: 48, pricedAmount: 400 });
    expect(result.costComplete).toBe(false);
  });

  it('полное списание не оставляет хвост стоимости', () => {
    expect(consumeStock({ amount: 3, totalCost: 10, pricedAmount: 3 }, 3).remaining)
      .toEqual({ amount: 0, totalCost: 0, pricedAmount: 0 });
  });

  it('уменьшает ручную корректировку пропорционально и увеличение делает неизвестным', () => {
    expect(adjustStock({ amount: 1000, totalCost: 200, pricedAmount: 1000 }, 700))
      .toEqual({ amount: 700, totalCost: 140, pricedAmount: 700 });
    expect(adjustStock({ amount: 700, totalCost: 140, pricedAmount: 700 }, 900))
      .toEqual({ amount: 900, totalCost: 140, pricedAmount: 700 });
  });

  it('отвергает отрицательные и превышающие количества', () => {
    expect(validStock({ amount: 10, totalCost: -1, pricedAmount: 10 })).toBe(false);
    expect(() => consumeStock({ amount: 10, totalCost: 5, pricedAmount: 10 }, 11)).toThrow();
    expect(() => addPurchase({ amount: 10, totalCost: 5, pricedAmount: 10 }, -1, 1)).toThrow();
  });
});

describe('стоимость рецепта', () => {
  const dish: Dish = {
    id: 'd1', title: 'Тесто', sectionId: 'lunch', timeMin: null, steps: [], notes: '',
    ingredients: [{ name: 'мука', amount: 200, unit: 'г', sortOrder: 0 }]
  };

  it('показывает точную, частичную и неизвестную стоимость', () => {
    expect(ingredientCost(dish.ingredients[0], new Map([['мука|г', item({ totalCost: 200, pricedAmount: 1000 })]])))
      .toEqual({ knownCost: 40, status: 'exact' });
    expect(ingredientCost(dish.ingredients[0], new Map([['мука|г', item()]])))
      .toEqual({ knownCost: 12, status: 'partial' });
    expect(formatCost(ingredientCost(dish.ingredients[0], new Map([['мука|г', item({ totalCost: 0, pricedAmount: 0 })]]))))
      .toBe('Н/Д');
  });

  it('не выдаёт точную цену при недостатке или отсутствии', () => {
    expect(dishCost(dish, new Map()).status).toBe('unavailable');
    expect(dishCost(dish, new Map([['мука|г', item({ amount: 100 })]])).status).toBe('unavailable');
  });

  it('форматирует частичную оценку с тильдой', () => {
    expect(formatCost({ knownCost: 12, status: 'partial' })).toBe('~12 ₽');
  });
});

describe('ввод цены продукта', () => {
  it('рассчитывает стоимость веса по цене за килограмм', () => {
    expect(productTotalCost('600', '350', 'г', 'kg')).toBe(210);
    expect(productTotalCost('199,90', '250,5', 'г', 'kg')).toBe(50.075);
  });
  it('сохраняет общую цену и различает пустую и нулевую', () => {
    expect(productTotalCost('210', '350', 'г')).toBe(210);
    expect(productTotalCost('', '350', 'г', 'kg')).toBeNull();
    expect(productTotalCost('0', '350', 'г', 'kg')).toBe(0);
    expect(productTotalCost('100', '2', 'шт', 'kg')).toBe(100);
  });
  it('оставляет некорректную цену для проверки валидацией', () => {
    expect(productTotalCost('abc', '350', 'г', 'kg')).toBeNaN();
    expect(productTotalCost('-0.00001', '1', 'г', 'kg')).toBeLessThan(0);
  });
});

describe('оценка рецепта с сохранёнными ценами', () => {
  const ingredient = { name: 'мука', amount: 200, unit: 'г' as const, sortOrder: 0 };
  const price = (patch: Partial<ProductPrice> = {}): ProductPrice => ({
    name: 'мука пшеничная', unit: 'г', unitPrice: 0.3, source: 'purchase', updatedAt: '2026-12-02T10:00:00Z', ...patch
  });
  const prices = () => indexProductPrices([price()]);
  const dish: Dish = { id: 'd', title: 'Тесто', sectionId: 'lunch', timeMin: null, notes: '', steps: [], ingredients: [ingredient] };
  it('использует стоимость остатка при наличии продукта, даже если его мало', () => {
    const stock = new Map([['мука|г', item({ amount: 100, totalCost: 20, pricedAmount: 100 })]]);
    expect(recipeIngredientCost(ingredient, stock, prices())).toEqual({ knownCost: 40, status: 'exact' });
    expect(ingredientCost(ingredient, stock).status).toBe('unavailable');
  });
  it('сохраняет цену отсутствующего или полностью израсходованного продукта', () => {
    expect(recipeIngredientCost(ingredient, new Map(), prices())).toEqual({ knownCost: 60, status: 'exact' });
    const depleted = new Map([['мука|г', item({ amount: 0, totalCost: 0, pricedAmount: 0 })]]);
    expect(recipeIngredientCost(ingredient, depleted, prices())).toEqual({ knownCost: 60, status: 'exact' });
  });
  it('учитывает новую цену и группы названий, но не смешивает единицы', () => {
    const updated = indexProductPrices([price(), price({ name: 'МУКА', unitPrice: 0.4, updatedAt: '2026-12-02T11:00:00Z' })]);
    expect(recipeIngredientCost(ingredient, new Map(), updated).knownCost).toBe(80);
    expect(recipeIngredientCost({ ...ingredient, unit: 'мл' }, new Map(), updated).status).toBe('unknown');
  });
  it('не превращает неизвестную цену в нулевую и отличает бесплатный продукт', () => {
    expect(recipeCost(dish, new Map())).toEqual({ knownCost: 0, status: 'unknown' });
    expect(recipeCost(dish, new Map(), indexProductPrices([price({ unitPrice: 0 })])))
      .toEqual({ knownCost: 0, status: 'exact' });
    expect(recipeCost({ ...dish, ingredients: [ingredient, { ...ingredient, name: 'соль' }] }, new Map(), prices()))
      .toEqual({ knownCost: 60, status: 'partial' });
  });
  it('помечает неполные остатки и начальную оценку без истории покупок', () => {
    expect(recipeCost(dish, new Map([['мука|г', item()]]), prices())).toEqual({ knownCost: 12, status: 'partial' });
    expect(recipeCost(dish, new Map(), indexProductPrices([price({ source: 'stock' })])).status).toBe('partial');
  });
  it('пересчитывает количество порций и не использует повреждённые цены', () => {
    expect(recipeCost({ ...dish, ingredients: [{ ...ingredient, amount: 600 }] }, new Map(), prices()).knownCost).toBe(180);
    expect(indexProductPrices([price({ unitPrice: NaN }), price({ unitPrice: -1 })]).size).toBe(0);
  });
});
