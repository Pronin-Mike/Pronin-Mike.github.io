// Browser-only test fixture. All Supabase requests are intercepted; no production writes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@fontsource-variable/manrope/wght.css';
import '../../src/index.css';
import DishEdit from '../../src/pages/DishEdit';
import { ToastProvider } from '../../src/components/Toast';
import { supabase } from '../../src/lib/supabase';
declare global { interface Window { photoSmoke: { uploads: number; savedPath: string | null } } }
window.photoSmoke = { uploads: 0, savedPath: null };
const id = '10000000-0000-4000-8000-000000000001';
const dish = { id, title: 'Курица с овощами', section_id: 'lunch', time_min: 10, steps: [], notes: '', image_path: null as string | null,
  ingredients: [{ name: 'Курица', amount: 500, unit: 'г', sort_order: 0 }] };
supabase.auth.getUser = async () => ({ data: { user: { id: '00000000-0000-4000-8000-000000000001' } }, error: null }) as never;
const actualFetch = window.fetch;
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes('.supabase.co/')) return actualFetch(input, init);
  const method = init?.method ?? 'GET';
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/storage/v1/object/')) { window.photoSmoke.uploads++; return json({ Key: 'uploaded' }); }
  if (url.includes('/rest/v1/dishes?') && method === 'PATCH') {
    const patch = JSON.parse(String(init?.body));
    Object.assign(dish, patch);
    if (patch.image_path) window.photoSmoke.savedPath = patch.image_path;
    return json(new Headers(init?.headers).get('Accept')?.includes('object+json') ? dish : [dish]);
  }
  if (url.includes('/rest/v1/dish_ingredients') && method !== 'GET') return new Response(null, { status: 204 });
  if (url.includes('/rest/v1/sections')) return json([{ id: 'lunch', title_ru: 'Обед', sort_order: 1 }]);
  if (url.includes('/rest/v1/dishes_full')) return json([dish]);
  return json([]);
};
createRoot(document.getElementById('root')!).render(<ToastProvider><MemoryRouter initialEntries={['/dish/'+id+'/edit']}><main className="mx-auto max-w-4xl p-4"><Routes>
  <Route path="/dish/:dishId/edit" element={<DishEdit />} />
  <Route path="/lunch/:dishId" element={<p>Фотография сохранена</p>} />
</Routes></main></MemoryRouter></ToastProvider>);
