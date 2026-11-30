import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: mocks }));
import { addShoppingIngredients, fetchShoppingList, setShoppingItemBought, deleteShoppingItems } from './api';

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
