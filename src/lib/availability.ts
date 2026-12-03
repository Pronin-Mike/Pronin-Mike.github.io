/* ============================================================================
 * availability.ts — вся логика сопоставления блюда и холодильника.
 *
 * Правила сопоставления, без пересчётов единиц:
 *   1. название сравнивается без учёта регистра и лишних пробелов;
 *   2. единица измерения должна совпадать точно (г ≠ мл ≠ шт);
 *   3. количество в холодильнике должно быть не меньше требуемого.
 *
 * Модуль чистый: без запросов к Supabase и без DOM — легко тестируется.
 * ========================================================================== */

import type {
  Availability,
  Dish,
  FridgeItem,
  MissingIngredient,
  Unit
} from './types';
import { isUnit } from './types';
import { getExpiryStatus } from './shelfLife';
import ingredientGroups from './ingredientGroups.json';

const ingredientAliases = new Map(Object.entries(ingredientGroups).flatMap(([group, names]) =>
  [group, ...names].map(name => [name, group] as const)));

/** Погрешность сравнения дробных количеств. */
const EPS = 1e-9;

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Ключ названия: регистр и повторные пробелы не важны. */
export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Известные варианты названий и группы по полным словам (без нечёткого поиска). */
export function ingredientNameKey(name: string): string {
  const key = normalizeName(name).replace(/ё/g, 'е');
  const alias = ingredientAliases.get(key);
  if (alias) return alias;
  const words = key.split(/[\s(),-]+/);
  if (words.includes('фарш')) return 'фарш';
  if (words.some(word => ['свинина', 'свиной', 'свиная', 'свиные', 'свиное'].includes(word))) return 'свинина';
  if (words.some(word => ['картофель', 'картошка'].includes(word))) return 'картофель';
  if (words.some(word => ['минтай', 'минтая', 'ментай', 'ментая'].includes(word))) return 'минтай';
  return key;
}

/** Ключ позиции холодильника: название + единица измерения. */
export function fridgeKey(name: string, unit: string): string {
  return `${ingredientNameKey(name)}|${unit}`;
}

/**
 * Индекс холодильника по ключу «название|единица».
 * Одинаковые позиции складываются — на случай дублей в БД.
 */
export function indexFridge(fridge: FridgeItem[]): Map<string, FridgeItem> {
  const index = new Map<string, FridgeItem>();

  for (const item of fridge) {
    const key = fridgeKey(item.name, item.unit);
    const existing = index.get(key);
    if (existing) {
      // Просроченная партия не должна перекрывать свежую с тем же названием.
      const existingExpired = getExpiryStatus(existing.expiresAt) === 'expired';
      const itemExpired = getExpiryStatus(item.expiresAt) === 'expired';
      if (existingExpired !== itemExpired) {
        if (existingExpired) index.set(key, item);
        continue;
      }
      index.set(key, {
        ...existing,
        amount: round3(existing.amount + item.amount),
        totalCost: (existing.totalCost ?? 0) + (item.totalCost ?? 0),
        pricedAmount: (existing.pricedAmount ?? 0) + (item.pricedAmount ?? 0)
      });
    } else {
      index.set(key, item);
    }
  }

  return index;
}

/** Поиск продукта в холодильнике (по индексу или по массиву). */
export function findFridgeItem(
  fridge: FridgeItem[] | Map<string, FridgeItem>,
  name: string,
  unit: string
): FridgeItem | undefined {
  if (fridge instanceof Map) {
    return fridge.get(fridgeKey(name, unit));
  }
  const key = fridgeKey(name, unit);
  return fridge.find((item) => fridgeKey(item.name, item.unit) === key);
}

/**
 * Считает доступность блюда по текущему холодильнику.
 *
 * @param dish блюдо с ингредиентами
 * @param fridge список продуктов (или уже построенный индекс)
 */
export function checkDish(
  dish: Dish,
  fridge: FridgeItem[] | Map<string, FridgeItem>
): Availability {
  const index = fridge instanceof Map ? fridge : indexFridge(fridge);
  const missing: MissingIngredient[] = [];
  const requirements = new Map<string, number>();
  for (const ingredient of dish.ingredients) {
    const key = fridgeKey(ingredient.name, ingredient.unit);
    requirements.set(key, round3((requirements.get(key) ?? 0) + ingredient.amount));
  }

  for (const ingredient of dish.ingredients) {
    const need = requirements.get(fridgeKey(ingredient.name, ingredient.unit))!;
    if (!isUnit(ingredient.unit)) {
      missing.push({ name: ingredient.name, need, have: 0, unit: ingredient.unit, reason: 'unit' });
      continue;
    }
    const product = index.get(fridgeKey(ingredient.name, ingredient.unit));

    if (!product) {
      // Продукт с таким названием есть, но в другой единице измерения?
      const sameName = [...index.values()].find(
        (item) => ingredientNameKey(item.name) === ingredientNameKey(ingredient.name)
      );

      missing.push({
        name: ingredient.name,
        need,
        have: sameName ? round3(sameName.amount) : 0,
        unit: ingredient.unit,
        reason: sameName ? 'unit' : 'absent',
        actualUnit: sameName && isUnit(sameName.unit) ? (sameName.unit as Unit) : undefined
      });
      continue;
    }

    if (product.amount + EPS < need) {
      missing.push({
        name: ingredient.name,
        need,
        have: round3(product.amount),
        unit: ingredient.unit,
        reason: 'short'
      });
      continue;
    }

    if (getExpiryStatus(product.expiresAt) === 'expired') {
      missing.push({
        name: ingredient.name,
        need,
        have: round3(product.amount),
        unit: ingredient.unit,
        reason: 'expired'
      });
    }
  }

  const total = dish.ingredients.length;
  const text = missingText(missing);

  return {
    available: missing.length === 0 && total > 0,
    missing,
    missingText: text,
    ready: total - missing.length,
    total
  };
}

/** Читаемое пояснение по одному недостающему ингредиенту. */
export function formatMissing(item: MissingIngredient): string {
  if (item.reason === 'absent') return `${item.name} ${item.need} ${item.unit}`;
  if (item.reason === 'expired') return `${item.name} ${item.need} ${item.unit} (просрочено)`;
  if (item.reason === 'unit') {
    return `${item.name} ${item.need} ${item.unit} (в холодильнике ${item.actualUnit ?? '?'})`;
  }
  return `${item.name} ${item.need} ${item.unit} (есть ${item.have} ${item.unit})`;
}

/** «сыр 50 г, молоко 200 мл» — для бейджа «Не хватает». */
export function missingText(missing: MissingIngredient[]): string {
  return missing.map((item) => `${item.name} ${item.need} ${item.unit}`).join(', ');
}

export function isDishAvailable(
  dish: Dish,
  fridge: FridgeItem[] | Map<string, FridgeItem>
): boolean {
  return checkDish(dish, fridge).available;
}

/** Только те блюда, которые можно приготовить прямо сейчас. */
export function availableDishes(dishList: Dish[], fridge: FridgeItem[]): Dish[] {
  const index = indexFridge(fridge);
  return dishList.filter((dish) => checkDish(dish, index).available);
}
