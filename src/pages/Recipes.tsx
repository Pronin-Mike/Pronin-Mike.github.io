import { useRecipeClock } from '../hooks/useRecipeClock';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Grid3X3, List, Plus, SlidersHorizontal } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import DishCard, { type RecipeCardMode } from '../components/DishCard';
import RecipeFiltersDialog, {
  toggleValue
} from '../components/RecipeFiltersDialog';
import { SkeletonCards } from '../components/Loading';
import {
  Button,
  Card,
  cn,
  Input,
  Select,
  SectionTitle
} from '../components/ui';
import { useCookbook } from '../hooks/useCookbook';
import ServingsControl from '../components/ServingsControl';
import { parseServings } from '../lib/servings';
import { MEALS } from '../lib/recipeCategories';
import {
  decorateRecipes,
  emptyFilters,
  filterRecipes,
  sortRecipes,
  SORTS,
  type RecipeFilters,
  type RecipeSort
} from '../lib/recipeCatalog';
import { ingredientNameKey } from '../lib/availability';
import groups from '../lib/ingredientGroups.json';
function readFilters(params: URLSearchParams): RecipeFilters {
  const f = emptyFilters();
  try {
    const saved = JSON.parse(params.get('filters') ?? 'null');
    if (saved && typeof saved === 'object') {
      for (const k of [
        'meals',
        'types',
        'availability',
        'include',
        'exclude'
      ] as const)
        if (Array.isArray(saved[k]))
          f[k] = saved[k].filter((v: unknown) => typeof v === 'string');
      for (const k of ['urgent', 'unknownCost'] as const)
        if (typeof saved[k] === 'boolean') f[k] = saved[k];
      for (const [k, min, max, step] of [
        ['time', 5, 120, 5],
        ['cost', 0, 1000, 25]
      ] as const)
        if (Number.isFinite(saved[k]))
          f[k] = Math.max(
            min,
            Math.min(max, Math.round(saved[k] / step) * step)
          );
      if (
        Array.isArray(saved.calories) &&
        saved.calories.length === 2 &&
        saved.calories.every(
          (v: unknown) => typeof v === 'number' && Number.isFinite(v)
        )
      )
        f.calories = [
          Math.max(0, Math.min(1500, saved.calories[0])),
          Math.max(0, Math.min(1500, saved.calories[1]))
        ].sort((a, b) => a - b) as [number, number];
    }
  } catch {
    /* malformed URL uses defaults */
  }
  if ((params.get('section') ?? '') in MEALS)
    f.meals = [params.get('section')!];
  if (params.get('availability') === 'ready' || params.get('available') === '1')
    f.availability = ['ready'];
  if (params.get('availability') === 'soon' || params.get('urgent') === '1')
    f.urgent = true;
  f.exclude = f.exclude.filter((v) => !f.include.includes(v));
  return f;
}
export default function Recipes() {
  const { dishes, fridge, priceIndex, loading, error, reload } = useCookbook();
  const [params, setParams] = useSearchParams(),
    query = params.get('q') ?? '',
    servings = parseServings(params.get('servings'));
  const filters = useMemo(() => readFilters(params), [params]);
  const sort = (
    (params.get('sort') ?? '') in SORTS ? params.get('sort') : 'recommended'
  ) as RecipeSort;
  const [open, setOpen] = useState(false),
    [mode, setModeState] = useState<RecipeCardMode>(() =>
      localStorage.getItem('recipe-card-mode') === '1' ? 1 : 3
    );
  const now = useRecipeClock();
  const decorated = useMemo(
    () => decorateRecipes(dishes, fridge, priceIndex, servings),
    [dishes, fridge, priceIndex, servings, now]
  );
  const visible = useMemo(
    () => sortRecipes(filterRecipes(decorated, filters, query), sort),
    [decorated, filters, query, sort]
  );
  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  };
  const apply = (f: RecipeFilters) => {
    const p = new URLSearchParams(params);
    for (const k of ['section', 'availability', 'available', 'urgent'])
      p.delete(k);
    p.set('filters', JSON.stringify(f));
    setParams(p, { replace: true });
    setOpen(false);
  };
  const reset = () => {
    const p = new URLSearchParams(params);
    for (const k of [
      'q',
      'filters',
      'section',
      'availability',
      'available',
      'urgent'
    ])
      p.delete(k);
    setParams(p, { replace: true });
  };
  const scrollKey = `recipes-scroll:${params.toString()}`;
  useLayoutEffect(() => {
    if (!loading)
      window.scrollTo(0, Number(sessionStorage.getItem(scrollKey)) || 0);
  }, [loading, scrollKey]);
  useEffect(() => {
    const save = () =>
      sessionStorage.setItem(scrollKey, String(window.scrollY));
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, [scrollKey]);
  const products = useMemo(() => {
    const inFridge = new Set(fridge.map((p) => ingredientNameKey(p.name)));
    const all = new Set([
      ...Object.keys(groups).map(ingredientNameKey),
      ...inFridge,
      ...dishes.flatMap((d) =>
        d.ingredients.map((i) => ingredientNameKey(i.name))
      )
    ]);
    return [...all].sort(
      (a, b) =>
        Number(inFridge.has(b)) - Number(inFridge.has(a)) ||
        a.localeCompare(b, 'ru')
    );
  }, [dishes, fridge]);
  const chips: { label: string; clear: () => void }[] = [];
  const clear = (patch: Partial<RecipeFilters>) =>
    apply({ ...filters, ...patch });
  if (filters.urgent)
    chips.push({
      label: 'Приготовь скорее',
      clear: () => clear({ urgent: false })
    });
  if (filters.availability.length)
    chips.push({
      label: filters.availability
        .map((v) => (v === 'ready' ? 'Можно приготовить' : 'Почти готово'))
        .join(', '),
      clear: () => clear({ availability: [] })
    });
  if (filters.types.length)
    chips.push(
      ...filters.types.map((t) => ({
        label: t,
        clear: () => clear({ types: filters.types.filter((v) => v !== t) })
      }))
    );
  if (filters.time < 120)
    chips.push({
      label: `До ${filters.time} мин`,
      clear: () => clear({ time: 120 })
    });
  if (filters.calories[0] > 0 || filters.calories[1] < 1500)
    chips.push({
      label: `${filters.calories[0]}–${filters.calories[1] === 1500 ? '∞' : filters.calories[1]} ккал`,
      clear: () => clear({ calories: [0, 1500] })
    });
  if (filters.cost < 1000)
    chips.push({
      label: `До ${filters.cost} ₽`,
      clear: () => clear({ cost: 1000 })
    });
  for (const k of ['include', 'exclude'] as const)
    chips.push(
      ...filters[k].map((v) => ({
        label: `${k === 'include' ? 'Содержит' : 'Без'}: ${v}`,
        clear: () => clear({ [k]: filters[k].filter((x) => x !== v) })
      }))
    );
  const count = [
    filters.meals.length,
    filters.types.length,
    filters.availability.length,
    filters.urgent,
    filters.time < 120,
    filters.calories[0] > 0 || filters.calories[1] < 1500,
    filters.cost < 1000,
    filters.include.length + filters.exclude.length
  ].filter(Boolean).length;
  if (error && !loading)
    return (
      <Card>
        <h1>Не удалось загрузить книгу</h1>
        <p>{error}</p>
        <Button onClick={() => void reload()}>Повторить</Button>
      </Card>
    );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-[26px] font-extrabold text-ink sm:text-[31px]">
            Мои рецепты
          </h1>
          <p className="text-sm text-ink-muted">{dishes.length} рецептов</p>
        </div>
        <Link
          to="/dish/new"
          aria-label="Добавить рецепт"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-terra-500 px-3 text-sm font-bold text-white"
        >
          <Plus className="size-4" />
          <span className="hidden min-[420px]:inline">Добавить рецепт</span>
        </Link>
      </header>
      <div className="flex min-w-0 gap-2">
        <Input
          className="min-w-0 flex-1"
          value={query}
          placeholder="Поиск рецепта"
          aria-label="Поиск рецепта"
          onChange={(e) => setParam('q', e.target.value)}
        />
        <Button variant="ghost" onClick={() => setOpen(true)}>
          <SlidersHorizontal className="size-4" />
          Фильтры{count ? ` (${count})` : ''}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <ServingsControl
          compact
          value={servings}
          onChange={(n) => setParam('servings', n === 1 ? '' : String(n))}
        />
        <div className="flex gap-1 rounded-xl border border-cream-300 bg-white p-1">
          {([1, 3] as const).map((v) => (
            <button
              type="button"
              key={v}
              aria-label={
                v === 1 ? 'Одна карточка в ряд' : 'Три карточки в ряд'
              }
              aria-pressed={mode === v}
              onClick={() => {
                setModeState(v);
                localStorage.setItem('recipe-card-mode', String(v));
              }}
              className={cn(
                'grid size-10 place-items-center rounded-lg',
                mode === v && 'bg-terra-100 text-terra-700'
              )}
            >
              {v === 1 ? (
                <List className="size-4" />
              ) : (
                <Grid3X3 className="size-4" />
              )}
            </button>
          ))}
        </div>
      </div>
      <div
        className="scrollbar-hide flex gap-2 overflow-x-auto pb-1"
        aria-label="Приём пищи"
      >
        {[['all', 'Все'], ...Object.entries(MEALS)].map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={
              id === 'all' ? !filters.meals.length : filters.meals.includes(id)
            }
            className={cn(
              'min-h-10 shrink-0 rounded-lg border px-3 text-sm font-semibold',
              (
                id === 'all'
                  ? !filters.meals.length
                  : filters.meals.includes(id)
              )
                ? 'bg-terra-100 border-terra-300 text-terra-700'
                : 'bg-white border-cream-300'
            )}
            onClick={() =>
              apply({
                ...filters,
                meals: id === 'all' ? [] : toggleValue(filters.meals, id)
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {chips.length ? (
        <div
          className="scrollbar-hide flex gap-2 overflow-x-auto pb-1"
          aria-label="Активные фильтры"
        >
          {chips.map((c) => (
            <button
              type="button"
              key={c.label}
              className="min-h-9 shrink-0 rounded-lg bg-cream-200 px-2 text-xs"
              onClick={c.clear}
              aria-label={`Снять фильтр ${c.label}`}
            >
              {c.label} ×
            </button>
          ))}
          <button
            type="button"
            className="shrink-0 text-xs text-terra-700"
            onClick={reset}
          >
            Сбросить все фильтры
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <p className="shrink-0 text-xs text-ink-muted">
          Найдено: {visible.length}
        </p>
        <Select
          className="max-w-[230px] text-sm"
          aria-label="Сортировка рецептов"
          value={sort}
          onChange={(e) => setParam('sort', e.target.value)}
        >
          {Object.entries(SORTS).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {loading ? (
        <SkeletonCards />
      ) : visible.length ? (
        <div
          className={cn(
            'grid gap-3',
            mode === 3 ? 'grid-cols-1 lg:grid-cols-3' : 'grid-cols-1'
          )}
        >
          {visible.map((i) => (
            <DishCard key={i.dish.id} {...i} mode={mode} />
          ))}
        </div>
      ) : (
        <Card className="flex flex-col items-center gap-3 py-10 text-center">
          <SectionTitle>
            {!dishes.length
              ? 'Пока нет рецептов'
              : query && !count
                ? 'Ничего не найдено по запросу'
                : 'Рецепты не найдены'}
          </SectionTitle>
          <p className="text-sm text-ink-soft">
            {!dishes.length
              ? 'Добавьте первый рецепт.'
              : 'Попробуйте изменить параметры фильтрации или сбросить ограничения'}
          </p>
          {dishes.length ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="ghost" onClick={() => setOpen(true)}>
                Изменить фильтры
              </Button>
              <Button onClick={reset}>Сбросить все фильтры</Button>
            </div>
          ) : null}
        </Card>
      )}
      {open ? (
        <RecipeFiltersDialog
          initial={filters}
          items={decorated}
          query={query}
          products={products}
          onClose={() => setOpen(false)}
          onApply={apply}
        />
      ) : null}
    </div>
  );
}
