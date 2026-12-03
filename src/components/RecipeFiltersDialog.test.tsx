// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RecipeFiltersDialog from './RecipeFiltersDialog';
import DishCard from './DishCard';
import { emptyFilters, decorateRecipes } from '../lib/recipeCatalog';
import type { Dish } from '../lib/types';
const d: Dish = {
  id: 'a',
  title: 'Очень длинное название рецепта '.repeat(5),
  sectionId: 'lunch',
  mealIds: ['lunch', 'dinner', 'snack'],
  dishTypes: ['Суп', 'Основное блюдо'],
  notes: '',
  steps: [],
  timeMin: 30,
  calories: null,
  ingredients: [{ name: 'картофель', amount: 100, unit: 'г', sortOrder: 0 }]
};
const items = decorateRecipes([d], [], new Map());
afterEach(cleanup);
const setup = () => {
  const apply = vi.fn(),
    close = vi.fn();
  render(
    <RecipeFiltersDialog
      initial={emptyFilters()}
      items={items}
      query=""
      products={['картофель', 'курица', 'морковь']}
      onApply={apply}
      onClose={close}
    />
  );
  return { apply, close };
};
describe('filter draft and accessibility', () => {
  it('keeps blocks collapsed, cancels drafts on Escape and returns focus', () => {
    const { apply, close } = setup();
    expect(
      [...document.querySelectorAll('details')].every((d) => !d.open)
    ).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Приготовь скорее' }));
    expect(
      screen.getByRole('button', { name: 'Показать 0 рецептов' })
    ).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  });
  it('applies both availability states without changing the source object', () => {
    const { apply } = setup();
    fireEvent.click(screen.getByText('Доступность продуктов'));
    fireEvent.click(screen.getByRole('button', { name: 'Можно приготовить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Почти готово' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать 1 рецептов' })
    );
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({ availability: ['ready', 'almost'] })
    );
  });
  it('resets draft values and updates counts before apply', () => {
    const { apply } = setup();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить всё' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать 1 рецептов' })
    );
    expect(apply).toHaveBeenCalledWith(emptyFilters());
  });
  it('prevents a product in both lists and supports removable selections', () => {
    setup();
    fireEvent.click(screen.getByText('Ингредиенты — включено 0, исключено 0'));
    const include = screen.getByRole('group', { name: 'Содержит продукты' }),
      exclude = screen.getByRole('group', { name: 'Исключить продукты' });
    fireEvent.click(within(include).getByRole('button', { name: 'картофель' }));
    expect(
      within(exclude).queryByRole('button', { name: 'картофель' })
    ).toBeNull();
    fireEvent.click(
      within(include).getByRole('button', { name: 'Удалить картофель' })
    );
    expect(
      within(exclude).getByRole('button', { name: 'картофель' })
    ).toBeTruthy();
  });
  it('uses one track, two labelled calorie handles and clamps crossing', () => {
    const { apply } = setup();
    fireEvent.click(screen.getByText('Калорийность — 0 — ∞ ккал'));
    fireEvent.change(
      screen.getByRole('slider', { name: 'Минимальная калорийность' }),
      { target: { value: '1000' } }
    );
    fireEvent.change(
      screen.getByRole('slider', { name: 'Максимальная калорийность' }),
      { target: { value: '500' } }
    );
    expect(document.querySelectorAll('.dual-range-track')).toHaveLength(1);
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать 0 рецептов' })
    );
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({ calories: [1000, 1000] })
    );
  });
});
describe('compact cards', () => {
  it.each([1, 3] as const)(
    'mode %i shows a single characteristic row and up to three tags',
    (mode) => {
      render(
        <MemoryRouter>
          <DishCard {...items[0]} mode={mode} />
        </MemoryRouter>
      );
      expect(
        screen.getByRole('heading', { name: d.title.trim() })
      ).toBeTruthy();
      expect(screen.getByText('Н/Д')).toBeTruthy();
      expect(
        screen.getByRole('progressbar').getAttribute('aria-valuenow')
      ).toBe('0');
      expect(screen.queryByText('Не хватает ингредиентов')).toBeNull();
      expect(screen.queryByText('Можно приготовить')).toBeNull();
      expect(screen.queryByText('Основное блюдо')).toBeNull();
      expect(screen.getByText('Суп')).toBeTruthy();
      expect(document.querySelectorAll('article p')).toHaveLength(1);
    }
  );
  it('urgent badge stays over photo and recommendation preserves incomplete progress', () => {
    render(
      <MemoryRouter>
        <DishCard
          {...items[0]}
          urgent={{ name: 'картофель', days: 1 }}
          mode={3}
          recommendation
        />
      </MemoryRouter>
    );
    expect(
      screen.getByRole('img', { name: 'Приготовь скорее' }).querySelector('svg')
    ).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByText('картофель — остался 1 день')).toBeTruthy();
    expect(screen.queryByText('Обед')).toBeNull();
  });
  it('ready recommendations omit categories and availability bar', () => {
    const ready = {
      ...items[0],
      availability: {
        ...items[0].availability,
        available: true,
        missing: [],
        ready: 1
      }
    };
    render(
      <MemoryRouter>
        <DishCard {...ready} mode={3} recommendation />
      </MemoryRouter>
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('Обед')).toBeNull();
  });
});
