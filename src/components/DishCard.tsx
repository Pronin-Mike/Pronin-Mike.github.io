import { AlarmClock, Clock, Flame, Wallet } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import DishPhoto from './DishPhoto';
import { formatCost, type CostEstimate } from '../lib/pricing';
import { visibleCategoryTags } from '../lib/recipeCategories';
import type { Availability, Dish } from '../lib/types';
import { cn } from './ui';
export type RecipeCardMode = 1 | 3;
export interface DishCardProps {
  dish: Dish;
  availability: Availability;
  portionCost: CostEstimate;
  mode: RecipeCardMode;
  urgent?: { name: string; days: number } | null;
  recommendation?: boolean;
}
export function AvailabilityBar({
  availability: a
}: {
  availability: Availability;
}) {
  const color =
    a.missing.length === 0
      ? '#53745D'
      : a.missing.length <= 2
        ? '#C5A052'
        : '#A4ADA7';
  return (
    <div className="mt-3 flex items-center gap-2 text-xs text-ink-muted">
      <div
        role="progressbar"
        aria-label="Обеспеченность ингредиентами"
        aria-valuemin={0}
        aria-valuemax={a.total || 1}
        aria-valuenow={a.ready}
        className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-cream-200"
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${a.total ? (a.ready / a.total) * 100 : 0}%`,
            backgroundColor: color
          }}
        />
      </div>
      <span className="shrink-0 tabular-nums">
        {a.ready} из {a.total}
      </span>
    </div>
  );
}
export default function DishCard({
  dish,
  availability,
  portionCost,
  mode,
  urgent,
  recommendation = false
}: DishCardProps) {
  const [params] = useSearchParams(),
    location = useLocation(),
    servings = params.get('servings');
  const href = `/${dish.sectionId}/${dish.id}${servings ? `?servings=${encodeURIComponent(servings)}` : ''}`;
  return (
    <article
      className={cn(
        'group relative min-w-0 overflow-hidden rounded-2xl border border-cream-300 bg-white shadow-soft',
        mode === 1
          ? 'grid grid-cols-[76px_minmax(0,1fr)] min-[361px]:grid-cols-[88px_minmax(0,1fr)] sm:grid-cols-[200px_minmax(0,1fr)]'
          : 'flex h-full flex-col'
      )}
    >
      <Link
        to={href}
        state={
          location.pathname === '/recipes'
            ? { recipesReturnTo: `${location.pathname}${location.search}` }
            : undefined
        }
        aria-label={`Открыть рецепт «${dish.title}»`}
        className="absolute inset-0 z-10 rounded-2xl focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-terra-500"
      />
      <div className={cn('relative min-h-32', mode === 1 && 'h-full')}>
        <DishPhoto
          path={dish.imagePath}
          title={dish.title}
          fill={mode === 1}
          className={mode === 1 ? 'h-full' : 'w-full'}
        />
        {urgent ? (
          <span role="img" aria-label="Приготовь скорее" title="Приготовь скорее" className="absolute right-2 top-2 rounded-md bg-honey-100 p-1.5 text-honey-700">
            <AlarmClock className="size-4" aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-3 sm:p-4 [container-type:inline-size]">
        <h2 className="line-clamp-2 break-words text-base font-extrabold leading-snug text-ink">
          {dish.title}
        </h2>
        <p
          className="mt-2 flex items-center gap-[.2em] whitespace-nowrap text-[clamp(9px,4.7cqi,12px)] tabular-nums text-ink-muted"
          title="Калорийность и стоимость одной порции"
        >
          <Clock className="size-[1em] shrink-0" />
          {dish.timeMin ?? '—'} мин<span>·</span>
          <Flame className="size-[1em] shrink-0" />
          {dish.calories ?? '—'} ккал<span>·</span>
          <Wallet className="size-[1em] shrink-0" />
          <span>{formatCost(portionCost)}</span>
        </p>
        {!recommendation || !availability.available ? (
          <AvailabilityBar availability={availability} />
        ) : null}
        {!recommendation ? (
          <div className="mt-auto flex flex-wrap gap-1 pt-3">
            {visibleCategoryTags(dish).map((t) => (
              <span
                key={t}
                className="rounded-md bg-cream-100 px-1.5 py-1 text-[10px] text-ink-muted"
              >
                {t}
              </span>
            ))}
          </div>
        ) : null}
        {recommendation && urgent ? (
          <p className="mt-3 text-xs text-ink-soft">
            {urgent.name} —{' '}
            {urgent.days === 0
              ? 'срок истекает сегодня'
              : urgent.days === 1
                ? 'остался 1 день'
                : `осталось ${urgent.days} дня`}
          </p>
        ) : null}
      </div>
    </article>
  );
}
