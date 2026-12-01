import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: mocks }));
import { addShoppingIngredients, fetchShoppingList, setShoppingItemBought, deleteShoppingItems } from './api';
import { shoppingShortages, type ShoppingItem } from './shoppingList';
import type { FridgeItem } from './types';

const breadStock = (amount: number, expiresAt: string | null = null): FridgeItem => ({
  id: 'bread', name: ' ХЛЕБ ', unit: 'г', amount, expiresAt, updatedAt: null
});
const demand = (name: string, amount: number, unit = 'г'): ShoppingItem => ({
  id: name, name, amount, unit, bought: false
});

describe('shopping shortages', () => {
  it('вычитает остатки по известным вариантам названий только один раз', () => {
    const stock = [{ ...breadStock(100), name: 'лук' }];
    expect(shoppingShortages([demand('лук репчатый', 70), demand('репчатый лук', 50)], stock))
      .toEqual([demand('репчатый лук', 20)]);
  });
  it('subtracts stock once from total demand across both sandwiches', () => {
    const items = [demand('хлеб', 120), demand('яйцо', 2, 'шт'), demand('огурец', 1, 'шт')];
    expect(shoppingShortages(items, [breadStock(100)]).map(({ name, amount }) => ({ name, amount }))).toEqual([
      { name: 'хлеб', amount: 20 }, { name: 'яйцо', amount: 2 }, { name: 'огурец', amount: 1 }
    ]);
    expect(items[0].amount).toBe(120);
  });
  it('hides fully stocked ingredients but retains demand for later additions', () => {
    expect(shoppingShortages([demand('хлеб', 60)], [breadStock(100)])).toEqual([]);
    expect(shoppingShortages([demand('хлеб', 120)], [breadStock(100)])[0].amount).toBe(20);
    expect(shoppingShortages([demand('хлеб', 120)], [breadStock(200)])).toEqual([]);
  });
  it('sums duplicate stock, ignores expired products and matches units exactly', () => {
    const items = [demand('хлеб', 120), demand('хлеб', 1, 'шт')];
    expect(shoppingShortages(items, [breadStock(40), breadStock(60), breadStock(500, '2000-01-01')]).map((item) => item.amount)).toEqual([20, 1]);
  });
  it('uses stock only once even if input has duplicate demand rows', () => {
    expect(shoppingShortages([demand('хлеб', 60), { ...demand('хлеб', 60), id: 'second' }], [breadStock(100)]).map((item) => item.amount)).toEqual([20]);
  });
  it('keeps purchased history from consuming stock for pending purchases', () => {
    const items = [{ ...demand('хлеб', 60), bought: true }, demand('хлеб', 120)];
    expect(shoppingShortages(items, [breadStock(100)]).map((item) => item.amount)).toEqual([60, 20]);
  });
  it('rounds fractional shortages', () => {
    expect(shoppingShortages([demand('хлеб', 0.3)], [breadStock(0.1)])[0].amount).toBe(0.2);
  });
});

describe('shopping list API', () => {
  beforeEach(() => vi.resetAllMocks());
  it('sends all ingredients in one atomic RPC', async () => {
    mocks.rpc.mockResolvedValue({ error: null });
    await addShoppingIngredients([{ name: 'Яйцо', unit: 'шт', amount: 6 }]);
    expect(mocks.rpc).toHaveBeenCalledWith('add_shopping_ingredients', { p_ingredients: [{ name: 'Яйцо', unit: 'шт', amount: 6 }] });
  });
  it('reports a failed addition', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'offline' } });
    await expect(addShoppingIngredients([])).rejects.toThrow('offline');
  });
  it('reads numeric amounts from the database', async () => {
    const query = { select: vi.fn(), order: vi.fn() };
    query.select.mockReturnValue(query);
    query.order.mockReturnValueOnce(query).mockResolvedValueOnce({ data: [{ id: 'a', name: 'Мука', unit: 'г', amount: '250.000', bought: false }], error: null });
    mocks.from.mockReturnValue(query);
    expect((await fetchShoppingList())[0].amount).toBe(250);
  });
  it('updates only the selected item and checks that it exists', async () => {
    const query = { update: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn() };
    query.update.mockReturnValue(query); query.eq.mockReturnValue(query); query.select.mockReturnValue(query);
    query.single.mockResolvedValue({ data: null, error: { message: 'missing' } });
    mocks.from.mockReturnValue(query);
    await expect(setShoppingItemBought('a', true)).rejects.toThrow('missing');
    expect(query.update).toHaveBeenCalledWith({ bought: true });
    expect(query.eq).toHaveBeenCalledWith('id', 'a');
  });
  it('does not delete anything for an empty selection', async () => {
    await deleteShoppingItems([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
