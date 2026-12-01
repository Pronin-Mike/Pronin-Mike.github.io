import { describe, expect, it } from 'vitest';
import {
  availableDishes,
  checkDish,
  formatMissing,
  fridgeKey,
  indexFridge,
  isDishAvailable,
  missingText,
  normalizeName
} from './availability';
import type { Dish, DishIngredient, FridgeItem } from './types';

/* ============================================================================
 * Проверки логики доступности: сопоставление строго по названию и единице.
 * ========================================================================== */

const fridge: FridgeItem[] = [
  { id: 'p1', name: 'яйца', amount: 10, unit: 'шт', updatedAt: null, expiresAt: null },
  { id: 'p2', name: 'сыр', amount: 120, unit: 'г', updatedAt: null, expiresAt: null },
  { id: 'p3', name: 'Масло сливочное', amount: 200, unit: 'мл', updatedAt: null, expiresAt: null }
];

function makeDish(ingredients: DishIngredient[], title = 'Тестовое блюдо'): Dish {
  return {
    id: 'd1',
    title,
    sectionId: 'breakfast',
    timeMin: 10,
    steps: [],
    notes: '',
    ingredients
  };
}

describe('normalizeName / fridgeKey', () => {
  it('игнорирует регистр, лишние пробелы и края', () => {
    expect(normalizeName('  Мука   Пшеничная ')).toBe('мука пшеничная');
    expect(fridgeKey(' МУКА ', 'г')).toBe('мука|г');
  });

  it('различает единицы измерения', () => {
    expect(fridgeKey('масло', 'г')).not.toBe(fridgeKey('масло', 'мл'));
  });
});

describe('checkDish', () => {
  it.each([
    ['Картофель', 'Картошка'], ['минтай', 'Филе ментая'], ['Филе минтая', 'Филе ментая'],
    ['Свинина', 'Свинина шея охлажденная'], ['Свинина', 'Лопатка свиная'], ['Фарш мясной', 'Фарш смешанный охлажденный'],
    ['Фарш мясной', 'Свинина фарш'], ['Фарш мясной', 'Фарш куриный'],
    ['Свинина', 'Свинина мякоть на суп'], ['Свинина', 'Свиная рулька'], ['Свинина', 'Свинина ребра'],
    ['Мука пшеничная', 'Мука'], ['яйца', 'Яйцо'], ['бёдра куриные', 'Куриное бедро'],
    ['лук репчатый', 'лук'], ['лук', 'Репчатый лук'],
    ['свинина мякоть', 'свинина'], ['свинина', 'Мякоть свинины'],
    ['свинина (мякоть)', 'свинина'], ['свёкла', 'свекла']
  ])('сопоставляет %s и %s', (recipeName, stockName) => {
    const dish = makeDish([{ name: recipeName, amount: 100, unit: 'г', sortOrder: 0 }]);
    const stock = [{ ...fridge[1], name: stockName, amount: 150 }];
    expect(availableDishes([dish], stock)).toEqual([dish]);
    expect(checkDish(dish, indexFridge(stock)).available).toBe(true);
    expect(checkDish(dish, [{ ...stock[0], amount: 50 }]).missing[0].reason).toBe('short');
    expect(checkDish(dish, [{ ...stock[0], unit: 'шт' }]).missing[0].reason).toBe('unit');
    expect(checkDish(dish, [{ ...stock[0], expiresAt: '2000-01-01' }]).missing[0].reason).toBe('expired');
  });

  it.each([['лук', 'лук зелёный'], ['свинина', 'фарш свиной'], ['свинина', 'говядина копченая']])(
    'не смешивает %s и %s', (recipeName, stockName) => {
      expect(checkDish(makeDish([{ name: recipeName, amount: 1, unit: 'г', sortOrder: 0 }]),
        [{ ...fridge[1], name: stockName }]).missing[0].reason).toBe('absent');
    }
  );

  it('суммирует свежие партии синонимов и общий расход ингредиентов', () => {
    const stock = [
      { ...fridge[1], id: 'a', name: 'лук', amount: 50 },
      { ...fridge[1], id: 'b', name: 'лук репчатый', amount: 70 },
      { ...fridge[1], id: 'c', name: 'лук', amount: 500, expiresAt: '2000-01-01' }
    ];
    const dish = makeDish([
      { name: 'лук', amount: 60, unit: 'г', sortOrder: 0 },
      { name: 'лук репчатый', amount: 60, unit: 'г', sortOrder: 1 }
    ]);
    expect(checkDish(dish, stock).available).toBe(true);
    expect(checkDish(dish, [...stock].reverse()).available).toBe(true);
    dish.ingredients[1].amount = 61;
    expect(checkDish(dish, stock).available).toBe(false);
  });

  it('блюдо доступно, когда всё есть', () => {
    const dish = makeDish([
      { name: 'яйца', amount: 3, unit: 'шт', sortOrder: 0 },
      { name: 'сыр', amount: 50, unit: 'г', sortOrder: 1 }
    ]);
    const availability = checkDish(dish, fridge);
    expect(availability.available).toBe(true);
    expect(availability.missing).toHaveLength(0);
    expect(availability.ready).toBe(2);
  });

  it('название сравнивается без учёта регистра и пробелов', () => {
    const dish = makeDish([{ name: ' ЯЙЦА ', amount: 3, unit: 'шт', sortOrder: 0 }]);
    expect(checkDish(dish, fridge).available).toBe(true);
  });

  it('другая единица измерения — продукт отсутствует', () => {
    const dish = makeDish([{ name: 'масло сливочное', amount: 30, unit: 'г', sortOrder: 0 }]);
    const availability = checkDish(dish, fridge);
    expect(availability.available).toBe(false);
    expect(availability.missing[0].reason).toBe('unit');
    expect(availability.missing[0].actualUnit).toBe('мл');
  });

  it('недостаточное количество помечается как нехватка', () => {
    const dish = makeDish([{ name: 'сыр', amount: 200, unit: 'г', sortOrder: 0 }]);
    const availability = checkDish(dish, fridge);
    expect(availability.missing[0].reason).toBe('short');
    expect(availability.missing[0].have).toBe(120);
  });

  it('неизвестный продукт считается отсутствующим', () => {
    const dish = makeDish([{ name: 'бекон', amount: 50, unit: 'г', sortOrder: 0 }]);
    const availability = checkDish(dish, fridge);
    expect(availability.missing[0].reason).toBe('absent');
    expect(availability.missing[0].have).toBe(0);
  });

  it('просроченный продукт не считается безопасно доступным', () => {
    const dish = makeDish([{ name: 'сыр', amount: 50, unit: 'г', sortOrder: 0 }]);
    const expiredFridge: FridgeItem[] = [{ ...fridge[1], expiresAt: '2000-01-01' }];
    const availability = checkDish(dish, expiredFridge);
    expect(availability.available).toBe(false);
    expect(availability.missing[0].reason).toBe('expired');
    expect(formatMissing(availability.missing[0])).toContain('просрочено');
  });

  it('собирает список недостающего и текст для бейджа', () => {
    const dish = makeDish([
      { name: 'яйца', amount: 3, unit: 'шт', sortOrder: 0 },
      { name: 'сыр', amount: 200, unit: 'г', sortOrder: 1 },
      { name: 'бекон', amount: 50, unit: 'г', sortOrder: 2 }
    ]);
    const availability = checkDish(dish, fridge);
    expect(availability.ready).toBe(1);
    expect(availability.total).toBe(3);
    expect(missingText(availability.missing)).toBe('сыр 200 г, бекон 50 г');
    expect(formatMissing(availability.missing[0])).toBe('сыр 200 г (есть 120 г)');
  });

  it('блюдо без ингредиентов недоступно', () => {
    expect(checkDish(makeDish([]), fridge).available).toBe(false);
  });

  it('одинаковые продукты в холодильнике складываются', () => {
    const index = indexFridge([
      { id: 'a', name: 'мука', amount: 500, unit: 'г', updatedAt: null, expiresAt: null },
      { id: 'b', name: 'МУКА', amount: 700, unit: 'г', updatedAt: null, expiresAt: null }
    ]);
    const dish = makeDish([{ name: 'мука', amount: 1200, unit: 'г', sortOrder: 0 }]);
    expect(checkDish(dish, index).available).toBe(true);
  });

  it('принимает заранее построенный индекс', () => {
    const dish = makeDish([{ name: 'сыр', amount: 50, unit: 'г', sortOrder: 0 }]);
    expect(isDishAvailable(dish, indexFridge(fridge))).toBe(true);
  });
});

describe('availableDishes', () => {
  it('оставляет только полностью доступные блюда', () => {
    const ready = makeDish([{ name: 'сыр', amount: 50, unit: 'г', sortOrder: 0 }], 'Готовое');
    const notReady = makeDish([{ name: 'свёкла', amount: 300, unit: 'г', sortOrder: 0 }], 'Неготовое');
    expect(availableDishes([ready, notReady], fridge).map((dish) => dish.title)).toEqual(['Готовое']);
  });
});
