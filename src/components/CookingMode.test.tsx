// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CookingMode from './CookingMode';
import { createCookingSession, loadCookingSession, reconcileCookingSession, saveCookingSession } from '../lib/cookingSession';
import { indexFridge } from '../lib/availability';
import type { Dish } from '../lib/types';

const dish: Dish = { id: 'd', title: 'Курица', sectionId: 'lunch', notes: '', steps: ['Сварить'], timeMin: 10,
  ingredients: [{ name: 'Курица', amount: 500, unit: 'г', sortOrder: 0 }, { name: 'Чеснок', amount: 10, unit: 'г', sortOrder: 1 }] };
const stock = indexFridge([{ id: 'p', name: 'Курица', amount: 1000, unit: 'г', expiresAt: null, updatedAt: null, totalCost: 400, pricedAmount: 1000 },
  { id: 'g', name: 'Чеснок', amount: 100, unit: 'г', expiresAt: null, updatedAt: null }]);
function setup(onCook = vi.fn().mockResolvedValue({ success: true, missing: [], cost: 120, costComplete: true })) {
  const session = { ...createCookingSession(dish), phase: 'confirm' as const };
  const props = { dish, fridgeIndex: stock, initialSession: session, onCook, onClose: vi.fn(), onCancelled: vi.fn(), onCompleted: vi.fn() };
  render(<CookingMode {...props} />);
  return props;
}
const input = (name = 'Курица') => screen.getByRole('textbox', { name: 'Фактически: '+name }) as HTMLInputElement;
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Завершить приготовление' }));

describe('cooking actual quantities UI', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);
  it('requires a stock choice, persists it and sends the selected product ID', async () => {
    const recipe = { ...dish, ingredients: [{ ...dish.ingredients[0], name: 'Свинина', amount: 200 }] };
    const products = [
      { id: 'meat', name: 'Свинина мякоть', amount: 500, unit: 'г' as const, expiresAt: null, updatedAt: null },
      { id: 'ribs', name: 'Свинина ребра', amount: 600, unit: 'г' as const, expiresAt: null, updatedAt: null }
    ];
    const onCook = vi.fn().mockResolvedValue({ success: true, missing: [], cost: 0 });
    render(<CookingMode dish={recipe} fridge={products} fridgeIndex={indexFridge(products)} initialSession={{ ...createCookingSession(recipe), phase: 'confirm' }}
      onCook={onCook} onClose={vi.fn()} onCancelled={vi.fn()} onCompleted={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Завершить приготовление' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Из холодильника: Свинина' }), { target: { value: 'ribs' } });
    expect(loadCookingSession()?.usage?.[0].productId).toBe('ribs');
    submit();
    await waitFor(() => expect(onCook).toHaveBeenCalledWith('d', expect.any(String), [expect.objectContaining({ product_id: 'ribs', amount: 200 })]));
  });
  it('edits, excludes, reenables last value, resets, and persists across back/reload', async () => {
    setup();
    fireEvent.change(input(), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Курица' }));
    expect(input().value).toBe('0'); expect(input().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Курица' }));
    expect(input().value).toBe('300');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Чеснок' }));
    expect(screen.getByText(/Фактически: 120 ₽/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'К шагам' }));
    fireEvent.click(screen.getByRole('button', { name: 'К завершению' }));
    expect(input().value).toBe('300');
    const restored = reconcileCookingSession(loadCookingSession()!, dish);
    cleanup();
    render(<CookingMode dish={dish} fridgeIndex={stock} initialSession={restored} onCook={vi.fn()} onClose={vi.fn()} onCancelled={vi.fn()} onCompleted={vi.fn()} />);
    expect(input().value).toBe('300');
    expect((screen.getByRole('checkbox', { name: 'Чеснок' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Восстановить количество по рецепту' }));
    expect(input().value).toBe('500'); expect(input('Чеснок').value).toBe('10');
  });
  it('sends actual usage and blocks double submission', async () => {
    const props = setup();
    fireEvent.change(input(), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Чеснок' }));
    const button = screen.getByRole('button', { name: 'Завершить приготовление' });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(props.onCook).toHaveBeenCalledTimes(1));
    expect(props.onCook).toHaveBeenCalledWith('d', expect.any(String), [expect.objectContaining({ index: 0, amount: 300 }), expect.objectContaining({ index: 1, amount: 0 })]);
    expect(await screen.findByText('Готовка завершена')).toBeTruthy();
    expect(loadCookingSession()).toBeNull();
  });
  it.each(['1001', '-1', 'NaN', ''])('blocks invalid or excessive quantity %s inline', value => {
    const props = setup();
    fireEvent.change(input(), { target: { value } });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Завершить приготовление' }) as HTMLButtonElement).disabled).toBe(true);
    expect(props.onCook).not.toHaveBeenCalled();
  });
  it('asks before finishing with all ingredients excluded', async () => {
    const props = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Курица' }));
    fireEvent.change(input('Чеснок'), { target: { value: '0' } });
    submit(); expect(props.onCook).not.toHaveBeenCalled();
    const confirm = screen.getByRole('dialog', { name: 'Завершить без списания?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Завершить без списания' }));
    await waitFor(() => expect(props.onCook).toHaveBeenCalledTimes(1));
    expect(props.onCook.mock.calls[0][2].every((item: { amount: number }) => item.amount === 0)).toBe(true);
  });
  it('keeps submitted values and operation ID after network loss, even across recipe change', async () => {
    const onCook = vi.fn().mockRejectedValueOnce(new Error('SQL secret')).mockResolvedValue({ success: true, missing: [], cost: 120, costComplete: true });
    const props = setup(onCook);
    fireEvent.change(input(), { target: { value: '300' } });
    submit();
    await screen.findByText(/Не удалось получить подтверждение сервера/);
    expect(input().disabled).toBe(true);
    expect(screen.queryByText(/SQL secret/)).toBeNull();
    const saved = loadCookingSession()!;
    expect(saved.usage![0].amount).toBe('300');
    const changed = reconcileCookingSession(saved, { ...dish, steps: ['Новый шаг'] });
    expect(changed.operationId).toBe(saved.operationId);
    submit();
    await waitFor(() => expect(onCook).toHaveBeenCalledTimes(2));
    expect(onCook.mock.calls[0]).toEqual(onCook.mock.calls[1]);
    expect(props.onCancelled).not.toHaveBeenCalled();
  });
  it('preserves draft but unlocks corrections on definitive server rejection', async () => {
    setup(vi.fn().mockResolvedValue({ success: false, missing: [{ name: 'Курица', need: 300, have: 200, unit: 'г', reason: 'short' }] }));
    fireEvent.change(input(), { target: { value: '300' } }); submit();
    await screen.findByText('Не хватает: Курица');
    expect(input().value).toBe('300'); expect(input().disabled).toBe(false);
    expect(loadCookingSession()!.operationId).toBeNull();
  });
  it('accepts old sessions without usage and ignores malformed optional draft', () => {
    const old = { ...createCookingSession(dish), phase: 'steps' as const, currentStep: 0 };
    delete old.usage;
    const restored = reconcileCookingSession(saveCookingSession(old), dish);
    expect(restored.phase).toBe('steps'); expect(restored.usage![0].amount).toBe('500');
    localStorage.setItem('fridge-cooking-v2', JSON.stringify({ ...old, usage: [{ amount: null }] }));
    expect(reconcileCookingSession(loadCookingSession()!, dish).usage![0].amount).toBe('500');
  });
});
