import { checkDish, indexFridge, ingredientNameKey } from './availability';
import { recipeCost, type CostEstimate } from './pricing';
import { recipeCategories } from './recipeCategories';
import { scaleDish } from './servings';
import { getRecipeUrgency } from './dishExpiry';
import type { Availability, Dish, FridgeItem, ProductPrice } from './types';
export interface CatalogItem {
  dish: Dish;
  availability: Availability;
  portionCost: CostEstimate;
  urgent: { name: string; days: number } | null;
}
export interface RecipeFilters {
  meals: string[];
  types: string[];
  availability: string[];
  urgent: boolean;
  time: number;
  calories: [number, number];
  cost: number;
  unknownCost: boolean;
  include: string[];
  exclude: string[];
}
export const emptyFilters = (): RecipeFilters => ({
  meals: [],
  types: [],
  availability: [],
  urgent: false,
  time: 120,
  calories: [0, 1500],
  cost: 1000,
  unknownCost: false,
  include: [],
  exclude: []
});
export const SORTS = {
  recommended: 'Рекомендуемые',
  availability: 'По доступности ингредиентов',
  fast: 'Сначала быстрые',
  slow: 'Сначала длительные',
  cheap: 'Сначала дешёвые',
  expensive: 'Сначала дорогие',
  low: 'Сначала низкокалорийные',
  high: 'Сначала высококалорийные',
  title: 'По названию — А–Я',
  new: 'По дате добавления — новые сначала'
};
export type RecipeSort = keyof typeof SORTS;
export function decorateRecipes(
  dishes: Dish[],
  fridge: FridgeItem[],
  prices: Map<string, ProductPrice>,
  servings = 1
): CatalogItem[] {
  const index = indexFridge(fridge);
  return dishes.map((base) => {
    const dish = scaleDish(base, servings),
      availability = checkDish(dish, index);
    const urgent = getRecipeUrgency(dish, fridge, availability);
    return {
      dish,
      availability,
      portionCost: recipeCost(base, index, prices),
      urgent
    };
  });
}
export function filterRecipes(
  items: CatalogItem[],
  f: RecipeFilters,
  query = ''
) {
  const q = query.trim().toLowerCase();
  return items.filter(({ dish, availability: a, portionCost: c, urgent }) => {
    const cats = recipeCategories(dish),
      names = new Set(dish.ingredients.map((i) => ingredientNameKey(i.name)));
    if (
      q &&
      ![dish.title, ...dish.ingredients.map((i) => i.name)].some((t) =>
        t.toLowerCase().includes(q)
      )
    )
      return false;
    if (f.meals.length && !f.meals.some((m) => cats.mealIds.includes(m)))
      return false;
    if (f.types.length && !f.types.some((t) => cats.dishTypes.includes(t)))
      return false;
    if (
      f.availability.length &&
      !f.availability.some((s) =>
        s === 'ready'
          ? a.available
          : a.missing.length >= 1 && a.missing.length <= 2
      )
    )
      return false;
    if (f.urgent && !urgent) return false;
    if (f.time < 120 && (dish.timeMin == null || dish.timeMin > f.time))
      return false;
    if (
      (f.calories[0] > 0 || f.calories[1] < 1500) &&
      (dish.calories == null ||
        dish.calories < f.calories[0] ||
        (f.calories[1] < 1500 && dish.calories > f.calories[1]))
    )
      return false;
    if (
      f.cost < 1000 &&
      (c.knownCost > f.cost || (!f.unknownCost && c.status !== 'exact'))
    )
      return false;
    return (
      f.include.every((n) => names.has(ingredientNameKey(n))) &&
      !f.exclude.some((n) => names.has(ingredientNameKey(n)))
    );
  });
}
const stable = (a: CatalogItem, b: CatalogItem) =>
  a.dish.title.localeCompare(b.dish.title, 'ru') ||
  a.dish.id.localeCompare(b.dish.id);
function numeric(
  a: number | null | undefined,
  b: number | null | undefined,
  desc = false
) {
  return a == null
    ? b == null
      ? 0
      : 1
    : b == null
      ? -1
      : (a - b) * (desc ? -1 : 1);
}
export function sortRecipes(
  items: CatalogItem[],
  sort: RecipeSort = 'recommended'
) {
  const rank = (i: CatalogItem) =>
    !i.availability.total
      ? Number.MAX_SAFE_INTEGER
      : i.availability.available
        ? i.urgent
          ? 0
          : 1
        : i.availability.missing.length + 1;
  return [...items].sort((a, b) => {
    let result = 0;
    switch (sort) {
      case 'recommended':
        result = rank(a) - rank(b);
        break;
      case 'availability':
        result = a.availability.missing.length - b.availability.missing.length;
        break;
      case 'fast':
      case 'slow':
        result = numeric(a.dish.timeMin, b.dish.timeMin, sort === 'slow');
        break;
      case 'cheap':
      case 'expensive':
        result = numeric(
          a.portionCost.status === 'exact' ? a.portionCost.knownCost : null,
          b.portionCost.status === 'exact' ? b.portionCost.knownCost : null,
          sort === 'expensive'
        );
        break;
      case 'low':
      case 'high':
        result = numeric(a.dish.calories, b.dish.calories, sort === 'high');
        break;
      case 'new':
        result = numeric(
          a.dish.createdAt ? Date.parse(a.dish.createdAt) : null,
          b.dish.createdAt ? Date.parse(b.dish.createdAt) : null,
          true
        );
        break;
    }
    return result || stable(a, b);
  });
}
export function mealAt(date: Date) {
  const hour = date.getHours();
  return hour >= 5 && hour < 11
    ? 'breakfast'
    : hour >= 11 && hour < 16
      ? 'lunch'
      : hour >= 16 && hour < 23
        ? 'dinner'
        : 'snack';
}
export function recommendations(items: CatalogItem[], date = new Date()) {
  const meal = mealAt(date),
    ready = sortRecipes(items.filter((i) => i.availability.available));
  const matching = ready.filter((i) =>
    recipeCategories(i.dish).mealIds.includes(meal)
  );
  const primary = (matching.length ? matching : ready).slice(0, 5),
    ids = new Set(primary.map((i) => i.dish.id));
  const urgent = items
    .filter((i) => i.urgent && !ids.has(i.dish.id))
    .sort(
      (a, b) =>
        a.availability.missing.length - b.availability.missing.length ||
        a.urgent!.days - b.urgent!.days ||
        stable(a, b)
    )
    .slice(0, 5);
  const title = matching.length
    ? {
        breakfast: 'Что на завтрак?',
        lunch: 'Что на обед?',
        dinner: 'Что на ужин?',
        snack: 'Что на перекус?'
      }[meal]
    : 'Что приготовить?';
  return { primary, urgent, title, meal: matching.length ? meal : null };
}
