import { beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc, from } }));
import { exportBackup, importBackup } from './api';
describe('recipe category backup roundtrip', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
    rpc.mockResolvedValue({ data: { fridge: 0, dishes: 1 }, error: null });
  });
  it('exports v3 and forwards all categories and photo references to the atomic restore RPC', async () => {
    const row = {
      id: 'dish',
      title: 'Суп',
      section_id: 'lunch',
      meal_ids: ['lunch', 'dinner', 'snack'],
      dish_types: ['Суп', 'Основное блюдо'],
      image_path: 'owner/dish/photo.jpg',
      time_min: 30,
      calories: 200,
      notes: '',
      steps: []
    };
    from.mockImplementation((table: string) => ({
      select: async () => ({
        data: table === 'dishes' ? [row] : [],
        error: null
      })
    }));
    const file = await exportBackup();
    expect(file.version).toBe(3);
    expect(file.dishes[0].meal_ids).toHaveLength(3);
    await importBackup(file, ['lunch', 'dinner', 'snack']);
    expect(rpc).toHaveBeenCalledWith(
      'restore_backup',
      expect.objectContaining({
        p_dishes: [
          expect.objectContaining({
            meal_ids: row.meal_ids,
            dish_types: row.dish_types,
            image_path: row.image_path
          })
        ]
      })
    );
  });
  it.each([1, 2])('accepts v%i rows with missing categories for server classification', async (version) => {
    from.mockImplementation((table: string) => ({
      select: async () => ({
        data:
          table === 'dishes'
            ? [
                {
                  id: 'd',
                  title: 'Омлет',
                  section_id: 'breakfast',
                  steps: [],
                  notes: '',
                  time_min: 10
                }
              ]
            : [],
        error: null
      })
    }));
    const file = await exportBackup();
    file.version = version;
    await importBackup(file, ['breakfast']);
    expect(rpc).toHaveBeenCalledWith(
      'restore_backup',
      expect.objectContaining({
        p_dishes: [
          expect.objectContaining({ title: 'Омлет', section_id: 'breakfast' })
        ]
      })
    );
  });
});
