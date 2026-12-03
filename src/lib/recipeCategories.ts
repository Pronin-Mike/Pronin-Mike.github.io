import type { DishInput } from './types';
export const MEALS = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус'
};
export const DISH_TYPES = [
  'Суп',
  'Салат',
  'Основное блюдо',
  'Гарнир',
  'Каша',
  'Блюдо из яиц',
  'Бутерброд',
  'Блины и оладьи',
  'Закуска',
  'Десерт',
  'Выпечка',
  'Напиток',
  'Пицца',
  'Пельмени и вареники',
  'Паста',
  'Соус'
];
// Ordered, deterministic rules; fallback assignments are explicitly reported by migration.
export const TYPE_RULES: [string, string][] = [
  ['Суп', 'суп|борщ|щи |^щи$|уха|рассольник|солянка'],
  ['Салат', 'салат|винегрет'],
  ['Блины и оладьи', 'блин|олад|панкейк|сырник'],
  ['Блюдо из яиц', 'омлет|яичниц|шакшук|^запеч[её]нные яйца'],
  ['Бутерброд', 'бутерброд|сэндвич|тост|гренк'],
  ['Каша', 'каша'],
  ['Пельмени и вареники', 'пельмен|вареник'],
  ['Пицца', 'пицц'],
  ['Паста', 'паста|макарон|спагетти'],
  ['Напиток', 'смузи|компот|морс|коктейль|кисель'],
  ['Выпечка', 'вафл|пирог|булоч|кекс|печень'],
  ['Десерт', 'десерт|творог с|творожная запеканка|йогурт с'],
  ['Соус', '^соус'],
  ['Гарнир', '^пюре|^рис отвар|^гречка отвар']
];
export function classifyRecipe(
  input: Pick<
    DishInput,
    'title' | 'sectionId' | 'ingredients' | 'steps' | 'notes'
  >
) {
  const title = input.title.toLowerCase();
  let types = TYPE_RULES.filter(([, rule]) =>
    new RegExp(rule, 'i').test(title)
  ).map(([type]) => type);
  let ambiguous = false;
  if (!types.length) {
    const context = [
      input.notes,
      ...input.steps,
      ...input.ingredients.map((i) => i.name)
    ]
      .join(' ')
      .toLowerCase();
    if (/бульон|варите суп/.test(context)) types = ['Суп'];
    else {
      types = ['Основное блюдо'];
      ambiguous = true;
    }
  }
  const meals = new Set([input.sectionId in MEALS ? input.sectionId : 'lunch']);
  if (['lunch', 'dinner'].includes(input.sectionId)) {
    meals.add('lunch');
    meals.add('dinner');
  }
  if (
    types.some((t) =>
      ['Бутерброд', 'Десерт', 'Блины и оладьи', 'Выпечка', 'Напиток'].includes(
        t
      )
    )
  )
    meals.add('snack');
  return { mealIds: [...meals], dishTypes: types, ambiguous };
}
export function recipeCategories(dish: DishInput) {
  if (dish.mealIds && dish.dishTypes) return { mealIds: dish.mealIds, dishTypes: dish.dishTypes };
  const fallback = classifyRecipe(dish);
  return {
    mealIds: dish.mealIds ?? fallback.mealIds,
    dishTypes: dish.dishTypes ?? fallback.dishTypes
  };
}
export function visibleCategoryTags(dish: DishInput) {
  const { mealIds, dishTypes } = recipeCategories(dish);
  const meals = Object.entries(MEALS)
    .filter(([id]) => mealIds.includes(id))
    .map(([, label]) => label);
  const types = [
    ...DISH_TYPES,
    ...dishTypes.filter((t) => !DISH_TYPES.includes(t)).sort()
  ].filter((t) => dishTypes.includes(t));
  return [meals[0], types[0], ...meals.slice(1), ...types.slice(1)]
    .filter((v): v is string => Boolean(v))
    .slice(0, 3);
}
