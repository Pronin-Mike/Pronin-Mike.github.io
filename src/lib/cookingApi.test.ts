import { beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc } }));
import { cookDish } from './api';
describe('cook RPC contract', () => {
  beforeEach(() => rpc.mockReset());
  it('preserves legacy callers and sends actual usage through the same RPC', async () => {
    rpc.mockResolvedValue({ data: { success: true, cost: 120, cost_complete: true }, error: null });
    await cookDish('d','op');
    expect(rpc).toHaveBeenLastCalledWith('cook_dish', { p_dish_id: 'd', p_operation_id: 'op' });
    const usage = [{ index: 0, name: 'Курица', unit: 'г', recipe_amount: 500, amount: 300 }];
    expect(await cookDish('d','op',usage)).toMatchObject({ success: true, cost: 120, costComplete: true });
    expect(rpc).toHaveBeenLastCalledWith('cook_dish', { p_dish_id: 'd', p_operation_id: 'op', p_usage: usage });
  });
  it('returns a definite rejection in Russian without SQL internals', async () => {
    rpc.mockResolvedValue({ error: { code: 'P0001', message: 'Recipe changed' } });
    expect(await cookDish('d','op',[])).toMatchObject({ success: false, message: expect.stringContaining('Рецепт изменился') });
    rpc.mockResolvedValue({ error: { code: '23514', message: 'SQL private constraint' } });
    const result = await cookDish('d','op',[]);
    expect(result.success).toBe(false); expect(result.message).not.toContain('SQL');
  });
  it('distinguishes a lost HTTP response so the caller retains the operation', async () => {
    rpc.mockResolvedValue({ error: { code: '', message: 'Failed to fetch' } });
    await expect(cookDish('d','op',[])).rejects.toThrow('Не удалось получить ответ сервера');
  });
});
