// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import RecipeSortMenu from './RecipeSortMenu';
import type { RecipeSort } from '../lib/recipeCatalog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function setup(initial: RecipeSort = 'recommended') {
  const change = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <RecipeSortMenu
          value={value}
          onChange={(next) => {
            change(next);
            setValue(next);
          }}
        />
        <button>Следующее поле</button>
      </>
    );
  }
  render(<Harness />);
  return {
    trigger: screen.getByRole('combobox', { name: 'Сортировка рецептов' }),
    change
  };
}
it('uses a themed listbox and commits the selected option', () => {
  const { trigger, change } = setup();
  expect(document.querySelector('select')).toBeNull();
  fireEvent.click(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getAllByRole('option')).toHaveLength(10);
  expect(
    screen
      .getByRole('option', { name: 'Рекомендуемые' })
      .getAttribute('aria-selected')
  ).toBe('true');
  fireEvent.click(screen.getByRole('option', { name: 'Сначала дешёвые' }));
  expect(change).toHaveBeenCalledWith('cheap');
  expect(trigger.textContent).toBe('Сначала дешёвые');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
it('supports arrows, Home, End and Enter without selecting on navigation', () => {
  const { trigger, change } = setup();
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'End' });
  expect(trigger.getAttribute('aria-activedescendant')).toBe(
    screen.getByRole('option', { name: 'По дате добавления — новые сначала' })
      .id
  );
  fireEvent.keyDown(trigger, { key: 'Home' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(change).toHaveBeenCalledWith('availability');
});
it('Escape, Tab and clicking outside close without changing sorting', () => {
  const { trigger, change } = setup('fast');
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger.textContent).toBe('Сначала быстрые');
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'Tab' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Следующее поле' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(change).not.toHaveBeenCalled();
});
it('supports Russian typeahead', () => {
  const { trigger, change } = setup();
  fireEvent.keyDown(trigger, { key: 'П' });
  fireEvent.keyDown(trigger, { key: 'о' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(change).toHaveBeenCalledWith('availability');
});
it('fits narrow viewports and opens upward when space below is limited', () => {
  vi.stubGlobal('innerWidth', 320);
  vi.stubGlobal('innerHeight', 640);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 60,
    right: 290,
    top: 500,
    bottom: 544,
    width: 230,
    height: 44,
    x: 60,
    y: 500,
    toJSON: () => ({})
  });
  const { trigger } = setup();
  fireEvent.click(trigger);
  const panel = screen.getByRole('listbox');
  expect(panel.style.width).toBe('296px');
  expect(panel.style.left).toBe('12px');
  expect(panel.style.bottom).toBe('148px');
  expect(panel.style.maxHeight).toBe('380px');
});
