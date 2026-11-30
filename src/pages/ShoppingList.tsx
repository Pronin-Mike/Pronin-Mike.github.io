import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Card, EmptyState } from '../components/ui';
import { useToast } from '../components/Toast';
import { formatAmount } from '../lib/format';
import { shoppingShortages, type ShoppingItem } from '../lib/shoppingList';
import type { FridgeItem } from '../lib/types';
import * as api from '../lib/api';

export default function ShoppingList() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const toast = useToast();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [fridge, setFridge] = useState<FridgeItem[]>([]);
  const visibleItems = useMemo(() => shoppingShortages(items, fridge), [items, fridge]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const [next, nextFridge] = await Promise.all([api.fetchShoppingList(), api.fetchFridge()]);
        if (active) { setItems(next); setFridge(nextFridge); setError(false); }
      }
      catch { if (active) setError(true); }
      finally { if (active) setLoading(false); }
    };
    setLoading(true);
    setItems([]);
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [userId]);
  const update = async (operation: () => Promise<void>) => {
    setBusy(true);
    try {
      await operation();
      const [next, nextFridge] = await Promise.all([api.fetchShoppingList(), api.fetchFridge()]);
      setItems(next); setFridge(nextFridge); setError(false);
    }
    catch (error) { toast.show(error instanceof Error ? error.message : 'Не удалось сохранить список покупок', 'error'); }
    finally { setBusy(false); }
  };

  return <div className="flex flex-col gap-4 animate-rise-in">
    <h1 className="font-display text-2xl text-ink">Список покупок</h1>
    <p className="text-sm text-ink-soft">В списке — недостающее количество для всех добавленных рецептов с учётом запасов холодильника.</p>
    {loading ? <Card>Загружаем список покупок…</Card> : error ? <Card>Не удалось загрузить список покупок. <Button variant="ghost" onClick={() => void update(async () => {})}>Повторить</Button></Card> : items.length === 0 ? <EmptyState icon={<ShoppingCart className="size-10" />} title="Список пока пуст" description="Откройте рецепт и нажмите «В список покупок»." action={<Link to="/recipes" className="font-semibold text-terra-600">Выбрать рецепт</Link>} /> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Осталось купить: {visibleItems.filter((item) => !item.bought).length}</p>
        <Button variant="ghost" disabled={busy} onClick={() => void update(() => api.deleteShoppingItems(items.map((item) => item.id)))}>Очистить список</Button>
        <Button variant="ghost" disabled={busy || !items.some((item) => item.bought)} onClick={() => void update(() => api.deleteShoppingItems(items.filter((item) => item.bought).map((item) => item.id)))}>Удалить купленное</Button>
      </div>
      {visibleItems.length === 0 ? <Card>Всё необходимое уже есть в холодильнике.</Card> : <Card><ul className="divide-y divide-cream-200">{visibleItems.map((item) => <li key={item.id} className="flex items-center gap-3 py-3">
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input type="checkbox" disabled={busy} checked={item.bought} onChange={() => void update(() => api.setShoppingItemBought(item.id, !item.bought))} className="size-5 shrink-0 accent-terra-500" />
          <span className={item.bought ? 'text-ink-muted line-through' : 'text-ink'}>{item.name} · {formatAmount(item.amount)} {item.unit}</span>
        </label>
        <Button variant="ghost" disabled={busy} aria-label={`Удалить ${item.name}`} onClick={() => void update(() => api.deleteShoppingItems([item.id]))}><Trash2 className="size-4" aria-hidden="true" /></Button>
      </li>)}</ul></Card>}
    </>}
  </div>;
}
