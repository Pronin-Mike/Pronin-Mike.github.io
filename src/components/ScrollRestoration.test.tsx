// @vitest-environment jsdom
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import CookingMode from './CookingMode';
import Modal from './Modal';
import { createCookingSession } from '../lib/cookingSession';
import type { Dish } from '../lib/types';

const dish: Dish = { id: 'dish', title: 'Суп', sectionId: 'lunch', timeMin: null, notes: '', steps: [],
  ingredients: [{ name: 'Картофель', amount: 100, unit: 'г', sortOrder: 0 }] };
function Scenario({ confirm = false }: { confirm?: boolean }) {
  const [cooking, setCooking] = useState(true);
  const [editorDialog, setEditorDialog] = useState(false);
  return cooking ? <CookingMode dish={dish} fridgeIndex={new Map()} initialSession={{ ...createCookingSession(dish), phase: confirm ? 'confirm' : 'prep' }}
    onCook={vi.fn()} onClose={() => setCooking(false)} onCancelled={() => setCooking(false)} onCompleted={() => setCooking(false)} />
    : <main><h1>Редактор рецепта</h1><button onClick={() => setEditorDialog(true)}>Открыть окно редактора</button>
      <Modal open={editorDialog} title="Окно редактора" onClose={() => setEditorDialog(false)}>Содержимое</Modal></main>;
}
describe('scroll restoration after cooking and recipe editing', () => {
  beforeEach(() => { document.body.removeAttribute('style'); localStorage.clear(); });
  afterEach(() => { cleanup(); document.body.removeAttribute('style'); });
  it('unlocks the page when cancellation closes cooking together with its nested dialog', () => {
    render(<Scenario />);
    fireEvent.click(screen.getByRole('button', { name: 'Отменить готовку' }));
    const dialog = screen.getByRole('dialog', { name: 'Отменить готовку?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить готовку' }));
    expect(screen.getByRole('heading', { name: 'Редактор рецепта' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Открыть окно редактора' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Окно редактора' })).getByRole('button', { name: 'Закрыть' }));
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
  });
  it('restores scroll after navigation unmounts an open final confirmation in StrictMode', () => {
    const view = render(<StrictMode><Scenario confirm /></StrictMode>);
    expect(screen.getByRole('dialog', { name: 'Завершение приготовления' })).toBeTruthy();
    view.unmount();
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
    expect(document.body.style.top).toBe('');
  });
  it('keeps the background locked when returning from confirmation to cooking', () => {
    render(<Scenario confirm />);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Завершение приготовления' })).getByRole('button', { name: 'Закрыть' }));
    expect(screen.getByRole('dialog', { name: 'Готовим: Суп' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть и сохранить' }));
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
  });
});
