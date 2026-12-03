import { ingredientNameKey } from '../lib/availability';
import { useState } from 'react';
import Modal from './Modal';
import { Button, Input } from './ui';
import { MEALS, DISH_TYPES } from '../lib/recipeCategories';
import {
  emptyFilters,
  filterRecipes,
  type CatalogItem,
  type RecipeFilters
} from '../lib/recipeCatalog';
export const toggleValue = (values: string[], value: string) =>
  values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
export function ChoiceTags({
  options,
  selected,
  onChange
}: {
  options: [string, string][];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([id, label]) => (
        <button
          type="button"
          key={id}
          aria-pressed={selected.includes(id)}
          className={`min-h-10 rounded-lg border px-3 text-sm ${selected.includes(id) ? 'border-terra-300 bg-terra-100 text-terra-700' : 'border-cream-300 bg-white text-ink-soft'}`}
          onClick={() => onChange(toggleValue(selected, id))}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
function ProductPicker({
  label,
  values,
  blocked,
  options,
  onChange
}: {
  label: string;
  values: string[];
  blocked: string[];
  options: string[];
  onChange: (v: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  return (
    <fieldset className="my-3">
      <legend className="mb-2 text-sm font-bold">{label}</legend>
      <div className="mb-2 flex flex-wrap gap-1">
        {values.map((v) => (
          <button
            type="button"
            key={v}
            onClick={() => onChange(values.filter((x) => x !== v))}
            className="min-h-9 rounded-lg bg-terra-100 px-2 text-sm"
            aria-label={`Удалить ${v}`}
          >
            {v} ×
          </button>
        ))}
      </div>
      <Input
        aria-label={`Поиск: ${label}`}
        placeholder="Поиск продуктов"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="mt-2 max-h-40 overflow-y-auto">
        {options
          .filter(
            (v) =>
              !blocked.includes(v) &&
              !values.includes(v) &&
              v.includes(ingredientNameKey(query))
          )
          .map((v) => (
            <button
              type="button"
              className="block min-h-10 w-full rounded-lg px-2 text-left text-sm hover:bg-terra-50"
              key={v}
              onClick={() => {
                onChange([...values, v]);
                setQuery('');
              }}
            >
              {v}
            </button>
          ))}
      </div>
    </fieldset>
  );
}
export default function RecipeFiltersDialog({
  initial,
  items,
  query,
  products,
  onClose,
  onApply
}: {
  initial: RecipeFilters;
  items: CatalogItem[];
  query: string;
  products: string[];
  onClose: () => void;
  onApply: (f: RecipeFilters) => void;
}) {
  const [f, set] = useState<RecipeFilters>(() => structuredClone(initial));
  const update = <K extends keyof RecipeFilters>(
    key: K,
    value: RecipeFilters[K]
  ) => set((prev) => ({ ...prev, [key]: value }));
  const summary = (label: string, value: string) =>
    `${label}${value ? ' — ' + value : ''}`;
  const time = f.time === 120 ? 'без ограничений' : `до ${f.time} мин`,
    cost = f.cost === 1000 ? 'без ограничений' : `до ${f.cost} ₽`;
  return (
    <Modal
      open
      title="Фильтры"
      onClose={onClose}
      footer={
        <Button className="w-full" onClick={() => onApply(f)}>
          Показать {filterRecipes(items, f, query).length} рецептов
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <button
          type="button"
          className="min-h-10 self-end text-sm font-bold text-terra-700"
          onClick={() => set(emptyFilters())}
        >
          Сбросить всё
        </button>
        <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
          Приготовь скорее
          <input
            type="checkbox"
            role="switch"
            checked={f.urgent}
            onChange={(e) => update('urgent', e.target.checked)}
          />
        </label>
        <details className="filter-section">
          <summary>
            {summary(
              'Доступность продуктов',
              f.availability
                .map((s) =>
                  s === 'ready' ? 'Можно приготовить' : 'Почти готово'
                )
                .join(', ')
            )}
          </summary>
          <button
            type="button"
            className="my-2 min-h-10 text-sm"
            onClick={() => update('availability', [])}
          >
            Все рецепты
          </button>
          <ChoiceTags
            options={[
              ['ready', 'Можно приготовить'],
              ['almost', 'Почти готово']
            ]}
            selected={f.availability}
            onChange={(v) => update('availability', v)}
          />
        </details>
        <details className="filter-section">
          <summary>
            {summary(
              'Приём пищи',
              f.meals.map((m) => MEALS[m as keyof typeof MEALS]).join(', ')
            )}
          </summary>
          <ChoiceTags
            options={Object.entries(MEALS)}
            selected={f.meals}
            onChange={(v) => update('meals', v)}
          />
        </details>
        <details className="filter-section">
          <summary>{summary('Тип блюда', f.types.join(', '))}</summary>
          <ChoiceTags
            options={DISH_TYPES.map((t) => [t, t])}
            selected={f.types}
            onChange={(v) => update('types', v)}
          />
        </details>
        <details className="filter-section">
          <summary>{summary('Время приготовления', time)}</summary>
          <label className="block py-3 text-sm">
            {f.time === 120 ? 'Без ограничений' : `До ${f.time} мин`}
            <input
              className="mt-3 w-full"
              type="range"
              aria-label="Максимальное время"
              min="5"
              max="120"
              step="5"
              value={f.time}
              onChange={(e) => update('time', Number(e.target.value))}
            />
          </label>
        </details>
        <details className="filter-section">
          <summary>
            {summary(
              'Калорийность',
              `${f.calories[0]} — ${f.calories[1] === 1500 ? '∞' : f.calories[1]} ккал`
            )}
          </summary>
          <div className="py-3 text-sm">
            {f.calories[0]} —{' '}
            {f.calories[1] === 1500
              ? 'без верхнего ограничения'
              : f.calories[1]}{' '}
            ккал
            <div className="dual-range mt-4">
              <div className="dual-range-track" />
              <input
                type="range"
                aria-label="Минимальная калорийность"
                min="0"
                max="1500"
                step="50"
                value={f.calories[0]}
                onChange={(e) =>
                  update('calories', [
                    Math.min(Number(e.target.value), f.calories[1]),
                    f.calories[1]
                  ])
                }
              />
              <input
                type="range"
                aria-label="Максимальная калорийность"
                min="0"
                max="1500"
                step="50"
                value={f.calories[1]}
                onChange={(e) =>
                  update('calories', [
                    f.calories[0],
                    Math.max(Number(e.target.value), f.calories[0])
                  ])
                }
              />
            </div>
          </div>
        </details>
        <details className="filter-section">
          <summary>{summary('Стоимость', cost)}</summary>
          <label className="block py-3 text-sm">
            {cost}
            <input
              className="mt-3 w-full"
              type="range"
              aria-label="Максимальная стоимость"
              min="0"
              max="1000"
              step="25"
              value={f.cost}
              onChange={(e) => update('cost', Number(e.target.value))}
            />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              className="mt-1"
              type="checkbox"
              checked={f.unknownCost}
              onChange={(e) => update('unknownCost', e.target.checked)}
            />
            Включать рецепты с неизвестной или неполной стоимостью
          </label>
        </details>
        <details className="filter-section">
          <summary>
            {summary(
              'Ингредиенты',
              `включено ${f.include.length}, исключено ${f.exclude.length}`
            )}
          </summary>
          <ProductPicker
            label="Содержит продукты"
            values={f.include}
            blocked={f.exclude}
            options={products}
            onChange={(v) => update('include', v)}
          />
          <ProductPicker
            label="Исключить продукты"
            values={f.exclude}
            blocked={f.include}
            options={products}
            onChange={(v) => update('exclude', v)}
          />
        </details>
      </div>
    </Modal>
  );
}
