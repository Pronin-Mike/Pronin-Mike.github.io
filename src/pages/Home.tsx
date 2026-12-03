import { useRecipeClock } from '../hooks/useRecipeClock';
import { useMemo } from 'react';
import DishCard from '../components/DishCard';
import { decorateRecipes, recommendations } from '../lib/recipeCatalog';
import { BookOpen, Camera, Plus, ScanLine } from 'lucide-react';
import { Link } from 'react-router-dom';
import ShelfLifeBadge from '../components/ShelfLifeBadge';
import { Button, Card, SectionTitle } from '../components/ui';
import { useCookbook } from '../hooks/useCookbook';
import { formatAmount } from '../lib/format';

export default function Home() {
  const {
    dishes,
    fridge,
    priceIndex,
    expiring,
    expired,
    loading,
    error,
    reload
  } = useCookbook();

  const attention = [...expired, ...expiring].slice(0, 5);
  const clock = useRecipeClock();
  const items = useMemo(
    () => decorateRecipes(dishes, fridge, priceIndex),
    [dishes, fridge, priceIndex, clock.toDateString()]
  );
  const picks = recommendations(items, clock);
  const available = items.filter((i) => i.availability.available);
  if (error && !loading) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <h1 className="font-display text-xl font-bold text-ink">
          Не удалось загрузить данные
        </h1>
        <p className="text-sm text-ink-soft">{error}</p>
        <Button onClick={() => void reload()}>Повторить</Button>
      </Card>
    );
  }

  const stats = [
    { label: 'Продукты', value: fridge.length, to: '/fridge' },
    {
      label: 'Сроки',
      value: expired.length + expiring.length,
      to: '/fridge?sort=expiry&expiring=1'
    },
    {
      label: 'Рецепты',
      value: available.length,
      to: '/recipes?availability=ready'
    }
  ];

  return (
    <div className="flex flex-col gap-6 animate-rise-in">
      <header>
        <p className="text-sm font-semibold text-terra-700">Обзор</p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          Мой холодильник
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Запасы, сроки годности и блюда, которые можно приготовить прямо
          сейчас.
        </p>
      </header>

      <section aria-label="Сводка" className="grid grid-cols-3 gap-2 sm:gap-4">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            to={stat.to}
            className="min-w-0 rounded-2xl border border-cream-300 bg-white p-3 shadow-soft transition hover:border-terra-300 hover:shadow-lift focus-visible:outline-none sm:p-5"
          >
            <span className="block truncate text-xs font-semibold text-ink-muted sm:text-sm">
              {stat.label}
            </span>
            <strong className="mt-1 block text-4xl font-extrabold leading-none tracking-tight text-ink sm:text-5xl">
              {loading ? '—' : stat.value}
            </strong>
          </Link>
        ))}
      </section>

      <section aria-label="Быстрые действия">
        <SectionTitle>Быстрые действия</SectionTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Link
            to="/fridge?add=1"
            className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-terra-500 px-4 text-[15px] font-bold text-white shadow-soft transition-colors hover:bg-terra-600"
          >
            <Plus className="size-5" aria-hidden="true" />
            Добавить продукт
          </Link>
          <Link
            to="/dish/new"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-cream-300 bg-white px-4 text-[15px] font-bold text-ink-soft transition-colors hover:bg-cream-100"
          >
            <BookOpen className="size-5" aria-hidden="true" />
            Добавить рецепт
          </Link>
        </div>
      </section>

      {!loading && attention.length ? (
        <Card className="p-0">
          <div className="flex items-center justify-between gap-3 border-b border-cream-300 px-4 py-3">
            <SectionTitle count={expired.length + expiring.length}>
              Требуют внимания
            </SectionTitle>
            <Link
              to="/fridge?sort=expiry&expiring=1"
              className="text-sm font-bold text-terra-700 hover:text-terra-600"
            >
              Все
            </Link>
          </div>
          <ul className="divide-y divide-cream-300">
            {attention.map((item) => (
              <li
                key={item.id}
                className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:flex-nowrap"
              >
                <span className="w-full min-w-0 break-words font-semibold leading-snug text-ink sm:w-auto sm:flex-1">
                  {item.name}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-ink-muted">
                  {formatAmount(item.amount)} {item.unit}
                </span>
                <ShelfLifeBadge
                  expiresAt={item.expiresAt}
                  className="max-w-full whitespace-normal"
                />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-terra-100 text-terra-700">
            <ScanLine className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              Добавить продукты из чека
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Сфотографируйте чек или выберите файл, проверьте распознанные
              позиции и только затем добавьте их.
            </p>
          </div>
        </div>
        <Link
          to="/receipts"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-terra-500 bg-white px-4 text-sm font-bold text-terra-700 transition-colors hover:bg-terra-50"
        >
          <Camera className="size-4" aria-hidden="true" />
          Сканировать чек
        </Link>
      </Card>
      {!loading && picks.primary.length ? (
        <section aria-label={picks.title}>
          <div className="flex items-center justify-between gap-3">
            <SectionTitle>{picks.title}</SectionTitle>
            <Link
              className="text-sm font-bold text-terra-700"
              to={`/recipes?availability=ready${picks.meal ? '&section=' + picks.meal : ''}`}
            >
              Все
            </Link>
          </div>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-2 snap-x">
            {picks.primary.map((item) => (
              <div key={item.dish.id} className="w-[280px] shrink-0 snap-start">
                <DishCard {...item} mode={3} recommendation />
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {!loading && picks.urgent.length ? (
        <section aria-label="Приготовь скорее">
          <div className="flex items-center justify-between gap-3">
            <SectionTitle>Приготовь скорее</SectionTitle>
            <Link
              className="text-sm font-bold text-terra-700"
              to="/recipes?urgent=1"
            >
              Все
            </Link>
          </div>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-2 snap-x">
            {picks.urgent.map((item) => (
              <div key={item.dish.id} className="w-[280px] shrink-0 snap-start">
                <DishCard {...item} mode={3} recommendation />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
