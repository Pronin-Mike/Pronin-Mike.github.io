// @vitest-environment jsdom
import { act, renderHook, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRecipeClock } from './useRecipeClock';
import { mealAt } from '../lib/recipeCatalog';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('switches meal at the exact boundary without polling', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 10, 59, 59));
  const { result } = renderHook(() => useRecipeClock());
  expect(mealAt(result.current)).toBe('breakfast');
  act(() => vi.advanceTimersByTime(1000));
  expect(mealAt(result.current)).toBe('lunch');
});
it('refreshes expiry date at midnight and resumes after sleep', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 23, 59, 59));
  const { result } = renderHook(() => useRecipeClock());
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.getDate()).toBe(4);
  vi.setSystemTime(new Date(2026, 11, 4, 16, 5));
  act(() => window.dispatchEvent(new Event('focus')));
  expect(mealAt(result.current)).toBe('dinner');
});
