// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DishEdit from './DishEdit';
import type { Dish } from '../lib/types';
const mocks = vi.hoisted(() => ({ prepare: vi.fn(), upload: vi.fn(), update: vi.fn(), create: vi.fn(), cookbook: vi.fn(), toast: vi.fn() }));
vi.mock('../lib/dishPhotos', () => ({ prepareDishPhoto: mocks.prepare, uploadDishPhoto: mocks.upload, getDishPhotoUrl: vi.fn().mockResolvedValue('https://signed.example/photo') }));
vi.mock('../lib/api', () => ({ updateDish: mocks.update, createDish: mocks.create }));
vi.mock('../hooks/useCookbook', () => ({ useCookbook: mocks.cookbook }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: mocks.toast }) }));
const dish: Dish = { id: 'dish', title: 'Суп', sectionId: 'lunch', notes: '', steps: [], timeMin: 10, imagePath: 'owner/dish/old.jpg',
  ingredients: [{ name: 'Картофель', amount: 100, unit: 'г', sortOrder: 0 }] };
function setup(isNew = false) {
  render(<MemoryRouter initialEntries={[isNew ? '/dish/new' : '/dish/dish/edit']}><Routes>
    <Route path="/dish/new" element={<DishEdit />} /><Route path="/dish/:dishId/edit" element={<DishEdit />} />
    <Route path="/lunch/dish" element={<div>Сохранённый рецепт</div>} />
  </Routes></MemoryRouter>);
}
const choose = () => fireEvent.change(screen.getByLabelText('Выбрать фотографию блюда'), { target: { files: [new File(['x'],'x.jpg',{ type: 'image/jpeg' })] } });
describe('recipe photo editing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:preview') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    mocks.cookbook.mockReturnValue({ sections: [{ id: 'lunch', title: 'Обед' }], dishes: [dish], fridge: [], loading: false });
    mocks.prepare.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
    mocks.upload.mockResolvedValue('owner/dish/new.jpg'); mocks.update.mockResolvedValue(dish); mocks.create.mockResolvedValue(dish);
  });
  afterEach(cleanup);
  it('shows a preview and saves a replacement with the recipe', async () => {
    setup(); choose();
    await waitFor(() => expect(screen.getByAltText('Суп').getAttribute('src')).toBe('blob:preview'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
    expect(await screen.findByText('Сохранённый рецепт')).toBeTruthy();
    expect(mocks.upload).toHaveBeenCalledWith('dish', expect.any(Blob));
    expect(mocks.update.mock.calls[0][1].imagePath).toBeUndefined();
  });
  it('removes the reference only when the user saves', async () => {
    setup(); fireEvent.click(screen.getByRole('button', { name: 'Удалить фото' }));
    expect(mocks.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('dish', expect.objectContaining({ imagePath: null })));
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it('shows file errors inline without submitting', async () => {
    mocks.prepare.mockRejectedValue(new Error('Выберите фотографию JPG, PNG или WebP.'));
    setup(); choose();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Выберите фотографию JPG, PNG или WebP.');
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('keeps the draft and retries the already-created recipe after upload failure', async () => {
    mocks.upload.mockRejectedValueOnce(new Error('Нет соединения'));
    setup(true);
    fireEvent.click(screen.getByRole('button', {name:'Обед'}));
    fireEvent.click(screen.getByRole('button', {name:'Суп'}));
    fireEvent.change(screen.getByLabelText('Название блюда'), { target: { value: 'Суп' } });
    fireEvent.change(screen.getByLabelText('Название ингредиента №1'), { target: { value: 'Картофель' } });
    fireEvent.change(screen.getByLabelText('Количество ингредиента №1'), { target: { value: '100' } });
    choose(); await waitFor(() => expect(screen.queryByText('Обрабатываем фото…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Создать рецепт' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Рецепт сохранён'));
    expect((screen.getByLabelText('Название блюда') as HTMLInputElement).value).toBe('Суп');
    fireEvent.click(screen.getByRole('button', { name: 'Создать рецепт' }));
    expect(await screen.findByText('Сохранённый рецепт')).toBeTruthy();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });
});
