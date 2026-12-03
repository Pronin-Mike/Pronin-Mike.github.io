import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decorateRecipes,
  emptyFilters,
  filterRecipes,
  sortRecipes,
  mealAt,
  recommendations,
  type CatalogItem,
  type RecipeSort
} from './recipeCatalog';
import { classifyRecipe, visibleCategoryTags } from './recipeCategories';
import type { Dish, FridgeItem } from './types';
const dish = (patch: Partial<Dish> = {}): Dish => ({
  id: 'a',
  title: 'Омлет',
  sectionId: 'breakfast',
  timeMin: 15,
  calories: 350,
  steps: [],
  notes: '',
  mealIds: ['breakfast', 'snack'],
  dishTypes: ['Блюдо из яиц'],
  ingredients: [{ name: 'яйцо', amount: 2, unit: 'шт', sortOrder: 0 }],
  ...patch
});
const stock = (patch: Partial<FridgeItem> = {}): FridgeItem => ({
  id: 'p',
  name: 'яйцо',
  amount: 4,
  unit: 'шт',
  updatedAt: null,
  expiresAt: null,
  totalCost: 40,
  pricedAmount: 4,
  ...patch
});
const decorate = (d = dish(), p = [stock()], n = 1) =>
  decorateRecipes([d], p, new Map(), n)[0];
const match = (
  i: CatalogItem,
  patch: Partial<ReturnType<typeof emptyFilters>> = {},
  q = ''
) => filterRecipes([i], { ...emptyFilters(), ...patch }, q).length > 0;
afterEach(() => vi.useRealTimers());
describe('shared catalog rules', () => {
  it('reuses serving availability and keeps per-portion prices and calories', () => {
    const i = decorate(dish(), [stock()], 3);
    expect(i.availability.available).toBe(false);
    expect(i.portionCost.knownCost).toBe(20);
    expect(i.dish.calories).toBe(350);
    expect(match(i, { availability: ['ready'] })).toBe(false);
  });
  it('does not call empty recipes available', () => {
    const i = decorate(dish({ ingredients: [] }));
    expect(i.availability.available).toBe(false);
    expect(i.availability.total).toBe(0);
    expect(i.urgent).toBeNull();
  });
  it('requires sufficient quantities and matching units', () => {
    expect(
      decorate(dish(), [stock({ amount: 1 })]).availability.available
    ).toBe(false);
    expect(
      decorate(dish(), [stock({ unit: 'г' })]).availability.available
    ).toBe(false);
  });
  it('aggregates usable batches without expired stock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 3, 12));
    const i = decorate(dish(), [
      stock({ amount: 1, expiresAt: '2026-12-03' }),
      stock({ id: 'b', amount: 1, expiresAt: '2026-12-10' }),
      stock({ id: 'old', amount: 100, expiresAt: '2026-12-02' })
    ]);
    expect(i.availability.available).toBe(true);
    expect(i.urgent?.days).toBe(0);
  });
  it.each([-1, 0, 1, 2, 3, 4])('urgency calendar offset %i', (days) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 3, 12));
    const expiresAt = new Date(Date.UTC(2026, 11, 3 + days))
      .toISOString()
      .slice(0, 10);
    expect(Boolean(decorate(dish(), [stock({ expiresAt })]).urgent)).toBe(
      days >= 0 && days <= 3
    );
  });
  it('unknown and invalid dates, zero stock do not cause urgency', () => {
    for (const p of [
      stock(),
      stock({ expiresAt: 'invalid' }),
      stock({ amount: 0, expiresAt: '2026-12-03' })
    ])
      expect(decorate(dish(), [p]).urgent).toBeNull();
  });
  it.each([0, 1, 2, 3, 4])(
    'urgency allows at most two missing ingredients: %i',
    (count) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 11, 3, 12));
      const d = dish();
      for (let x = 0; x < count; x++)
        d.ingredients.push({
          name: 'missing' + x,
          amount: 1,
          unit: 'г',
          sortOrder: x + 1
        });
      expect(
        Boolean(decorate(d, [stock({ expiresAt: '2026-12-06' })]).urgent)
      ).toBe(count <= 2);
    }
  );
  it('all selected include products, any excluded product, use canonical names', () => {
    const i = decorate(
      dish({
        ingredients: [
          { name: 'Картошка', amount: 1, unit: 'г', sortOrder: 0 },
          { name: 'Курица', amount: 1, unit: 'г', sortOrder: 1 }
        ]
      })
    );
    expect(match(i, { include: ['картофель', 'курица'] })).toBe(true);
    expect(match(i, { include: ['картофель', 'морковь'] })).toBe(false);
    expect(match(i, { exclude: ['морковь', 'картофель'] })).toBe(false);
  });
  it('OR within categories, AND between groups and search', () => {
    const i = decorate();
    expect(
      match(
        i,
        { meals: ['dinner', 'breakfast'], types: ['Суп', 'Блюдо из яиц'] },
        'яйцо'
      )
    ).toBe(true);
    expect(match(i, { meals: ['dinner'], types: ['Блюдо из яиц'] })).toBe(
      false
    );
    expect(match(i, { meals: ['breakfast'], types: ['Суп'] })).toBe(false);
    expect(match(i, {}, 'не существует')).toBe(false);
  });
  it('ready and almost can be combined', () => {
    const ready = decorate(),
      almost = decorate(dish(), []);
    expect(match(ready, { availability: ['ready', 'almost'] })).toBe(true);
    expect(match(almost, { availability: ['ready', 'almost'] })).toBe(true);
    expect(match(almost, { availability: ['ready'] })).toBe(false);
    expect(match(ready, { availability: ['almost'] })).toBe(false);
  });
  it('slider endpoints mean unlimited; known boundaries inclusive', () => {
    const i = decorate(dish({ timeMin: 180, calories: 2000 }));
    expect(match(i)).toBe(true);
    expect(match(i, { time: 115 })).toBe(false);
    expect(match(i, { calories: [0, 1450] })).toBe(false);
    const normal = decorate();
    expect(match(normal, { time: 15, calories: [350, 350], cost: 20 })).toBe(
      true
    );
    expect(match(normal, { time: 10 })).toBe(false);
    expect(match(normal, { calories: [400, 1500] })).toBe(false);
    expect(match(normal, { cost: 0 })).toBe(false);
  });
  it('unknown calories and time are excluded only with corresponding active limits', () => {
    const i = decorate(dish({ calories: null, timeMin: null }));
    expect(match(i)).toBe(true);
    expect(match(i, { calories: [0, 500] })).toBe(false);
    expect(match(i, { time: 30 })).toBe(false);
  });
  it.each(['unknown', 'partial', 'unavailable'] as const)(
    'incomplete price %s',
    (status) => {
      const i = { ...decorate(), portionCost: { status, knownCost: 20 } };
      expect(match(i)).toBe(true);
      expect(match(i, { cost: 25 })).toBe(false);
      expect(match(i, { cost: 25, unknownCost: true })).toBe(true);
      expect(match(i, { cost: 0, unknownCost: true })).toBe(false);
    }
  );
  it('recommended ranking ignores price calories and time', () => {
    const base = decorate();
    const make = (
      id: string,
      missing: number,
      urgent = false
    ): CatalogItem => ({
      ...base,
      dish: { ...base.dish, id, title: id, timeMin: 100, calories: 1000 },
      availability: {
        ...base.availability,
        available: missing === 0,
        missing: Array.from({ length: missing }, () => ({
          name: 'x',
          need: 1,
          have: 0,
          unit: 'г',
          reason: 'absent'
        }))
      },
      urgent: urgent ? { name: 'x', days: 1 } : null
    });
    const items = [
      make('many', 3),
      make('two', 2),
      make('one', 1),
      make('ready', 0),
      make('urgent', 0, true)
    ];
    expect(sortRecipes(items).map((i) => i.dish.id)).toEqual([
      'urgent',
      'ready',
      'one',
      'two',
      'many'
    ]);
  });
  it.each([
    'fast',
    'slow',
    'cheap',
    'expensive',
    'low',
    'high',
    'new'
  ] as RecipeSort[])('unknown values at the end in %s', (sort) => {
    const base = decorate();
    const unknown = {
      ...base,
      dish: {
        ...base.dish,
        id: 'unknown',
        timeMin: null,
        calories: null,
        createdAt: null
      },
      portionCost: { status: 'partial' as const, knownCost: 999 }
    };
    const known = {
      ...base,
      dish: { ...base.dish, id: 'known', createdAt: '2026-12-01' }
    };
    expect(sortRecipes([unknown, known], sort)[1].dish.id).toBe('unknown');
  });
  it.each(
    Object.keys({
      recommended: 1,
      availability: 1,
      fast: 1,
      slow: 1,
      cheap: 1,
      expensive: 1,
      low: 1,
      high: 1,
      title: 1,
      new: 1
    }) as RecipeSort[]
  )('stable ties in %s', (sort) => {
    const a = decorate();
    const b = { ...a, dish: { ...a.dish, id: 'b' } };
    expect(sortRecipes([b, a], sort).map((i) => i.dish.id)).toEqual(['a', 'b']);
  });
  it('shows at most three tags while preserving both groups', () => {
    const d = dish({
      mealIds: ['breakfast', 'lunch', 'dinner', 'snack'],
      dishTypes: ['Блюдо из яиц', 'Основное блюдо', 'Закуска', 'Салат']
    });
    expect(visibleCategoryTags(d)).toHaveLength(3);
    expect(visibleCategoryTags(d)).toContain('Завтрак');
    expect(visibleCategoryTags(d)).toContain('Салат');
    expect(d.mealIds).toHaveLength(4);
  });
  it('legacy classification preserves meal and adds deterministic types', () => {
    const d = dish({ title: 'Борщ', sectionId: 'lunch' });
    expect(classifyRecipe(d)).toMatchObject({
      mealIds: ['lunch', 'dinner'],
      dishTypes: ['Суп']
    });
  });
});
describe('time-of-day recommendations', () => {
  it.each([
    [0, 'snack'],
    [4, 'snack'],
    [5, 'breakfast'],
    [10, 'breakfast'],
    [11, 'lunch'],
    [15, 'lunch'],
    [16, 'dinner'],
    [22, 'dinner'],
    [23, 'snack']
  ] as const)('hour %i -> %s', (hour, meal) =>
    expect(mealAt(new Date(2026, 11, 3, hour))).toBe(meal)
  );
  it('falls back to available recipes and hides when none available', () => {
    const i = decorate();
    const r = recommendations([i], new Date(2026, 11, 3, 12));
    expect(r.title).toBe('Что приготовить?');
    expect(r.meal).toBeNull();
    expect(r.primary).toHaveLength(1);
    expect(recommendations([decorate(dish(), [])]).primary).toEqual([]);
  });
  it('limits carousels to five, deduplicates with primary priority, includes missing urgency', () => {
    const i = decorate();
    const items = Array.from({ length: 14 }, (_, n) => ({
      ...i,
      dish: { ...i.dish, id: String(n), title: String(n) },
      urgent: { name: 'яйцо', days: n % 3 }
    }));
    const r = recommendations(items, new Date(2026, 11, 3, 6));
    expect(r.primary).toHaveLength(5);
    expect(r.urgent).toHaveLength(5);
    expect(
      r.urgent.every((x) => !r.primary.some((y) => x.dish.id === y.dish.id))
    ).toBe(true);
  });
  it('recomputes when stock changes', () => {
    expect(recommendations([decorate()]).primary).toHaveLength(1);
    expect(recommendations([decorate(dish(), [])]).primary).toHaveLength(0);
  });
});

it('never treats unsupported matching units as available', () => {
  const invalid = 'кг' as Dish['ingredients'][number]['unit'];
  const d = dish({ ingredients: [{name:'картофель',amount:1,unit:invalid,sortOrder:0}] });
  expect(decorate(d,[stock({name:'картофель',unit:invalid,amount:10})]).availability.available).toBe(false);
});
