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
it('never scrolls the recipe document when first opening or navigating the popup', () => {
  const original = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView'
  );
  const ancestorScroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: ancestorScroll
  });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('scrollY', 480);
  try {
    const { trigger } = setup('new');
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox').style.position).toBe('fixed');
    fireEvent.keyDown(trigger, { key: 'Home' });
    fireEvent.keyDown(trigger, { key: 'End' });
    fireEvent.keyDown(trigger, { key: 'Escape' });
    fireEvent.click(trigger);
    expect(ancestorScroll).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(window.scrollY).toBe(480);
  } finally {
    if (original)
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
it('keeps keyboard navigation visible by scrolling only the listbox', () => {
  const rect = (top: number, height: number) => ({
    left: 0,
    right: 304,
    top,
    bottom: top + height,
    width: 304,
    height,
    x: 0,
    y: top,
    toJSON: () => ({})
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      if (this.getAttribute('role') === 'listbox') return rect(100, 200);
      if (this.getAttribute('role') === 'option') {
        const menu = this.parentElement!;
        const index = [...menu.children].indexOf(this);
        return rect(100 + index * 44 - menu.scrollTop, 44);
      }
      return rect(40, 44);
    }
  );
  const { trigger } = setup();
  fireEvent.click(trigger);
  const menu = screen.getByRole('listbox');
  Object.defineProperty(menu, 'clientHeight', {
    configurable: true,
    value: 200
  });
  fireEvent.keyDown(trigger, { key: 'End' });
  expect(menu.scrollTop).toBeGreaterThan(0);
  fireEvent.keyDown(trigger, { key: 'Home' });
  expect(menu.scrollTop).toBe(0);
});
it('preserves manual listbox scrolling instead of snapping back to the selected option', () => {
  const rect = (top: number, height: number) => ({
    left: 0,
    right: 304,
    top,
    bottom: top + height,
    width: 304,
    height,
    x: 0,
    y: top,
    toJSON: () => ({})
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      if (this.getAttribute('role') === 'listbox') return rect(100, 200);
      if (this.getAttribute('role') === 'option') {
        const menu = this.parentElement!;
        return rect(
          100 + [...menu.children].indexOf(this) * 44 - menu.scrollTop,
          44
        );
      }
      return rect(40, 44);
    }
  );
  const { trigger } = setup();
  fireEvent.click(trigger);
  const menu = screen.getByRole('listbox');
  Object.defineProperty(menu, 'clientHeight', {
    configurable: true,
    value: 200
  });
  menu.scrollTop = 180;
  fireEvent.scroll(menu);
  expect(menu.scrollTop).toBe(180);
  menu.scrollTop = 240;
  fireEvent.scroll(menu);
  expect(menu.scrollTop).toBe(240);
  fireEvent(window, new Event('resize'));
  expect(menu.scrollTop).toBe(240);
  expect(
    screen
      .getByRole('option', { name: 'Рекомендуемые' })
      .getAttribute('aria-selected')
  ).toBe('true');
});
it('allows native touch scrolling while retaining mouse focus handling', () => {
  const { trigger } = setup();
  fireEvent.click(trigger);
  const option = screen.getByRole('option', { name: 'Рекомендуемые' });
  for (const pointerType of ['touch', 'mouse']) {
    const event = new Event('pointerdown', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    fireEvent(option, event);
    expect(event.defaultPrevented).toBe(pointerType === 'mouse');
  }
  expect(screen.getByRole('listbox').classList.contains('touch-pan-y')).toBe(
    true
  );
});
