// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { acquirePageScrollLock } from './scrollLock';

afterEach(() => { document.body.removeAttribute('style'); vi.restoreAllMocks(); Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 }); });
describe('shared page scroll lock', () => {
  it.each([[0,1], [1,0]])('restores original styles only after both owners release (%s, %s)', (first, last) => {
    document.body.style.setProperty('overflow', 'auto', 'important');
    document.body.style.width = '90%'; document.body.style.padding = '12px';
    const original = document.body.style.cssText;
    const release = [acquirePageScrollLock(), acquirePageScrollLock()];
    release[first](); release[first]();
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.overflow).toBe('hidden');
    release[last]();
    expect(document.body.style.cssText).toBe(original);
    const next = acquirePageScrollLock();
    release[last](); // An old cleanup cannot release the new lock.
    expect(document.body.style.position).toBe('fixed');
    next(); expect(document.body.style.cssText).toBe(original);
  });
  it('restores the first page scroll offset rather than a nested overlay offset', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 480 });
    const parent = acquirePageScrollLock();
    expect(document.body.style.top).toBe('-480px');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    const child = acquirePageScrollLock();
    parent(); expect(scrollTo).not.toHaveBeenCalled();
    child(); expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 480, behavior: 'auto' });
  });
});
