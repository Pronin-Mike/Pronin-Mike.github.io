// Real recipe/cooking/editor components with intercepted API calls; no production writes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/manrope/wght.css';
import '../../src/index.css';
import DishDetail from '../../src/pages/DishDetail';
import DishEdit from '../../src/pages/DishEdit';
import { ToastProvider } from '../../src/components/Toast';
const id = '10000000-0000-4000-8000-000000000001';
const dish = { id, title: 'Суп', section_id: 'lunch', time_min: 10, steps: ['Сварить'], notes: Array(30).fill('Заметка для проверки прокрутки страницы.').join('\n'),
  ingredients: [{ name: 'Картофель', amount: 100, unit: 'г', sort_order: 0 }] };
const actualFetch = window.fetch;
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes('.supabase.co/')) return actualFetch(input, init);
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/rest/v1/rpc/cook_dish')) return json({ success: true, cost: 10, cost_complete: true });
  if (url.includes('/rest/v1/dishes?') && init?.method === 'PATCH') return json(dish);
  if (url.includes('/rest/v1/dish_ingredients') && init?.method !== 'GET') return new Response(null, { status: 204 });
  if (url.includes('/rest/v1/sections')) return json([{ id: 'lunch', title_ru: 'Обед', sort_order: 1 }]);
  if (url.includes('/rest/v1/dishes_full')) return json([dish]);
  if (url.includes('/rest/v1/fridge_items')) return json([{ id: 'stock', name: 'Картофель', amount: 1000, unit: 'г', total_cost: 100, priced_amount: 1000, expires_at: null }]);
  return json([]);
};
window.history.replaceState(null, '', '#/lunch/'+id);
createRoot(document.getElementById('root')!).render(<React.StrictMode><ToastProvider><HashRouter>
  <main className="mx-auto max-w-4xl p-4"><Routes><Route path="/lunch/:dishId" element={<DishDetail />} /><Route path="/dish/:dishId/edit" element={<DishEdit />} />
    <Route path="/recipes" element={<div style={{ height: 2400 }}>Список рецептов</div>} /></Routes></main>
</HashRouter></ToastProvider></React.StrictMode>);
