// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ShoppingList from './ShoppingList';
import { ToastProvider } from '../components/Toast';
import * as api from '../lib/api';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'owner' } } }) }));
vi.mock('../lib/api', () => ({ fetchShoppingList: vi.fn(), fetchFridge: vi.fn() }));
const showList = () => render(<MemoryRouter><ToastProvider><ShoppingList /></ToastProvider></MemoryRouter>);
beforeEach(() => {
  vi.mocked(api.fetchFridge).mockResolvedValue([{ id: 'stock', name: 'Хлеб', unit: 'г', amount: 100, expiresAt: null, updatedAt: null }]);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('shows only the shortage from the total recipe requirements', async () => {
  vi.mocked(api.fetchShoppingList).mockResolvedValue([
    { id: 'bread', name: 'Хлеб', amount: 120, unit: 'г', bought: false },
    { id: 'eggs', name: 'Яйцо', amount: 2, unit: 'шт', bought: false },
    { id: 'cucumber', name: 'Огурец', amount: 1, unit: 'шт', bought: false }
  ]);
  showList();
  expect(await screen.findByText('Хлеб · 20 г')).toBeTruthy();
  expect(screen.getByText('Яйцо · 2 шт')).toBeTruthy();
  expect(screen.getByText('Огурец · 1 шт')).toBeTruthy();
  expect(screen.queryByText('Хлеб · 120 г')).toBeNull();
});

it('hides fully covered demand and explains that everything is available', async () => {
  vi.mocked(api.fetchShoppingList).mockResolvedValue([{ id: 'bread', name: 'Хлеб', amount: 60, unit: 'г', bought: false }]);
  showList();
  expect(await screen.findByText('Всё необходимое уже есть в холодильнике.')).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Очистить список' })).toBeTruthy();
});

it('shows an error instead of incorrect shortages when the fridge fails to load', async () => {
  vi.mocked(api.fetchShoppingList).mockResolvedValue([{ id: 'bread', name: 'Хлеб', amount: 120, unit: 'г', bought: false }]);
  vi.mocked(api.fetchFridge).mockRejectedValue(new Error('offline'));
  showList();
  expect(await screen.findByText(/Не удалось загрузить список покупок/)).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
});
