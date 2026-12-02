// Layout fixture: photo requests are intercepted by the browser smoke test.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import '@fontsource-variable/manrope/wght.css';
import '../../src/index.css';
import DishCard from '../../src/components/DishCard';
import type { Dish } from '../../src/lib/types';
const dish: Dish = { id: 'preview', title: 'Гречка с тушёной курицей и морковью', sectionId: 'lunch', timeMin: 50, steps: [], notes: '', imagePath: 'fixture/photo.jpg',
  ingredients: [{ name: 'Гречка', amount: 140, unit: 'г', sortOrder: 0 }] };
const availability = { available: false, missing: [], missingText: 'Гречка 140 г, курица 200 г', ready: 0, total: 1 };
const props = { dish, availability, portionCost: { knownCost: 125, status: 'exact' as const }, fridgeIndex: new Map(), expiryStatus: 'none' as const, sectionTitle: 'Обед' };
createRoot(document.getElementById('root')!).render(<MemoryRouter><main className="mx-auto grid max-w-3xl gap-4 p-4">
  <DishCard {...props} mode={1} />
  <DishCard {...props} dish={{ ...dish, id: 'placeholder', imagePath: null }} mode={1} />
  <div className="max-w-xs"><DishCard {...props} mode={3} /></div>
</main></MemoryRouter>);
