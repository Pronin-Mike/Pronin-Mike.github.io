// Isolated visual test of the production component; no Supabase writes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope/wght.css';
import '../../src/index.css';
import CookingMode from '../../src/components/CookingMode';
import { createCookingSession } from '../../src/lib/cookingSession';
import { indexFridge } from '../../src/lib/availability';
import type { Dish } from '../../src/lib/types';
const dish: Dish = { id: 'visual', title: 'Курица с овощами', sectionId: 'lunch', notes: '', steps: ['Приготовьте ингредиенты'], timeMin: 30,
  ingredients: ['Курица', 'Картофель', 'Лук', 'Масло', 'Чеснок', 'Морковь', 'Перец', 'Зелень', 'Соль', 'Специи'].map((name,index) => ({ name, amount: index===0 ? 500 : 100, unit: index===3 ? 'мл' : 'г', sortOrder: index })) };
const fridge = indexFridge(dish.ingredients.map((item,index) => ({ id: String(index), name: item.name, amount: 1000, unit: item.unit, expiresAt: null, updatedAt: null, totalCost: index===0 ? 400 : 100, pricedAmount: 1000 })));
createRoot(document.getElementById('root')!).render(<CookingMode dish={dish} fridgeIndex={fridge} initialSession={{ ...createCookingSession(dish), phase: 'confirm' }} onCook={async () => ({ success: true, missing: [], cost: 120, costComplete: true })} onClose={() => {}} onCancelled={() => {}} onCompleted={() => {}} />);
