import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, MoreHorizontal, X } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import CookingProductSelect from './CookingProductSelect';
import { Button, Card, IconButton, Input, cn } from './ui';
import Modal from './Modal';
import { defaultUsage, evaluateUsage, type CookUsageInput } from '../lib/cookingUsage';
import { checkDish, fridgeKey, normalizeName } from '../lib/availability';
import { recipeIngredientCost, recipeCost, formatCost } from '../lib/pricing';
import { formatAmount } from '../lib/format';
import { getExpiryStatus } from '../lib/shelfLife';
import type { CookingSession } from '../lib/cookingSession';
import { clearCookingSession, saveCookingSession } from '../lib/cookingSession';
import type { CookResult, Dish, FridgeItem, ProductPrice } from '../lib/types';
import { acquirePageScrollLock } from '../lib/scrollLock';

interface CookingModeProps {
  dish: Dish;
  fridgeIndex: Map<string, FridgeItem>;
  priceIndex?: Map<string, ProductPrice>;
  fridge?: FridgeItem[];
  initialSession: CookingSession;
  onClose: () => void;
  onCancelled: () => void;
  onCook: (dishId: string, operationId: string, usage?: CookUsageInput[]) => Promise<CookResult>;
  onCompleted: () => void;
  onRefresh?: () => Promise<void>;
}

export default function CookingMode({ dish, fridgeIndex, priceIndex, fridge, initialSession, onClose, onCancelled, onCook, onCompleted, onRefresh }: CookingModeProps) {
  const [session, setSession] = useState(initialSession);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cookError, setCookError] = useState<string | null>(null);
  const [result, setResult] = useState<CookResult | null>(null);
  const inFlight = useRef(false);
  const [emptyConfirm, setEmptyConfirm] = useState(false);
  const usage = session.usage?.length === dish.ingredients.length ? session.usage : defaultUsage(dish);
  const actual = evaluateUsage(dish, usage, fridgeIndex, fridge);
  const actualCost = actual.count ? actual.cost : { knownCost: 0, status: 'exact' as const };
  const editUsage = (index: number, patch: Partial<(typeof usage)[number]>) => {
    if (session.operationId || busy) return;
    update({ usage: usage.map((item, i) => i === index ? { ...item, ...patch } : item) });
    setCookError(null);
  };
  const cost = useMemo(() => recipeCost(dish, fridgeIndex, priceIndex), [dish, fridgeIndex, priceIndex]);
  const availability = useMemo(() => checkDish(dish, fridgeIndex), [dish, fridgeIndex]);

  useEffect(() => acquirePageScrollLock(), []);

  useEffect(() => {
    setSession((current) => saveCookingSession(current));
  }, [session.phase, session.currentStep, session.preparedIngredients, session.usage]);

  useEffect(() => { if (session.phase === 'confirm') void onRefresh?.(); }, [session.phase, onRefresh]);

  const update = (next: Partial<CookingSession>) => setSession((current) => ({ ...current, ...next }));
  const minimize = () => {
    if (!result?.success) saveCookingSession(session);
    onClose();
  };
  const cancel = () => { clearCookingSession(); setCancelOpen(false); onCancelled(); };
  const phaseIndex = session.phase === 'prep' ? 0 : session.phase === 'steps' ? 1 : 2;

  const ingredientRows = dish.ingredients.map((ingredient, index) => {
    const product = fridgeIndex.get(fridgeKey(ingredient.name, ingredient.unit));
    const missing = availability.missing.find((item) => normalizeName(item.name) === normalizeName(ingredient.name) && item.unit === ingredient.unit);
    const expired = missing?.reason === 'expired' || (product ? getExpiryStatus(product.expiresAt) === 'expired' : false);
    return { ingredient, index, product, expired, enough: !missing, missing, cost: recipeIngredientCost(ingredient, fridgeIndex, priceIndex) };
  });
  const canWriteOff = actual.valid;

  const finish = async () => {
    if ((!canWriteOff && !session.operationId) || inFlight.current) return;
    inFlight.current = true;
    const operationId = session.operationId ?? crypto.randomUUID();
    const submittedUsage = session.submittedUsage ?? actual.payload;
    const withOperation = saveCookingSession({ ...session, operationId, submittedUsage });
    setSession(withOperation);
    setBusy(true);
    setCookError(null);
    try {
      const nextResult = await onCook(dish.id, operationId, submittedUsage);
      if (!nextResult.success) {
        setCookError(nextResult.message ?? (nextResult.missing.length ? `Не хватает: ${nextResult.missing.map((item) => item.name).join(', ')}` : 'Сервер отклонил списание.'));
        setSession(saveCookingSession({ ...withOperation, operationId: null, submittedUsage: undefined }));
        return;
      }
      clearCookingSession();
      setResult(nextResult);
    } catch (caught) {
      setCookError('Не удалось получить подтверждение сервера. Повторите запрос: он безопасен и не спишет продукты дважды. До получения ответа расход изменить нельзя.');
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] min-h-[100dvh] overflow-y-auto overscroll-contain bg-cream-100 text-ink" role="dialog" aria-modal="true" aria-label={`Готовим: ${dish.title}`}>
      <div className="mx-auto flex min-h-[100dvh] max-w-[1100px] flex-col px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))] sm:px-6 sm:pt-6">
        <header className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">{dish.title}</h1>
            <p className="mt-1 text-sm text-ink-muted">Режим готовки{dish.timeMin ? ` · ${dish.timeMin} минут` : ''}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <IconButton label="Свернуть и сохранить" onClick={minimize}><MoreHorizontal className="size-5" /></IconButton>
            <IconButton disabled={busy || !!session.operationId && !result?.success} label={result?.success ? 'Закрыть' : 'Отменить готовку'} onClick={() => result?.success ? onCompleted() : setCancelOpen(true)}><X className="size-5" /></IconButton>
          </div>
        </header>

        <div className="my-4 flex gap-1.5" aria-label={`Этап ${phaseIndex + 1} из 3`}>
          {[0, 1, 2].map((index) => <span key={index} className={cn('h-2 flex-1 rounded-full', index <= phaseIndex ? 'bg-terra-500' : 'bg-cream-300')} />)}
        </div>

        {result?.success ? (
          <main className="mx-auto grid w-full max-w-[660px] flex-1 place-items-center text-center">
            <Card className="w-full p-8"><span className="mx-auto grid size-14 place-items-center rounded-full bg-green-50 text-green-700"><Check className="size-7" /></span><h2 className="mt-4 font-display text-3xl font-extrabold">Готовка завершена</h2><p className="mt-2 text-ink-soft">Ингредиенты списаны одной серверной операцией.</p><p className="mt-3 font-bold">Стоимость: {result.costComplete ? `${(result.cost ?? 0).toFixed(2)} ₽` : (result.cost ?? 0) > 0 ? `≈ ${(result.cost ?? 0).toFixed(2)} ₽, данные неполные` : 'Н/Д'}</p><Button className="mt-6" size="lg" onClick={onCompleted}>Вернуться к рецепту</Button></Card>
          </main>
        ) : session.phase === 'prep' ? (
          <main className="mx-auto w-full max-w-[660px]">
            <h2 className="font-display text-2xl font-extrabold sm:text-3xl">Подготовка ингредиентов</h2>
            <p className="mt-2 text-sm text-ink-soft">Отметьте подготовленные продукты. Галочки не изменяют запасы.</p>
            <Card className="mt-5 divide-y divide-cream-300 p-0">
              {ingredientRows.map(({ ingredient, index, expired, enough, missing }) => (
                <label key={`${normalizeName(ingredient.name)}-${ingredient.unit}-${index}`} className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input type="checkbox" className="size-5 accent-terra-500" checked={session.preparedIngredients.includes(index)} onChange={() => update({ preparedIngredients: session.preparedIngredients.includes(index) ? session.preparedIngredients.filter((item) => item !== index) : [...session.preparedIngredients, index] })} />
                  <span className="min-w-0 flex-1"><strong className="block truncate">{ingredient.name}</strong><small className={expired ? 'text-berry-700' : enough ? 'text-green-700' : 'text-honey-700'}>{missing ? missingReason(missing) : 'Есть в холодильнике'}</small></span>
                  <strong className="shrink-0 text-sm">{ingredient.amount} {ingredient.unit}</strong>
                </label>
              ))}
            </Card>
            <div className="mt-5 flex justify-end"><Button size="lg" onClick={() => update({ phase: dish.steps.length ? 'steps' : 'confirm', currentStep: 0 })}>Начать готовить</Button></div>
          </main>
        ) : null}

        {session.phase === 'steps' ? (
          <main className="grid flex-1 gap-5 md:grid-cols-[minmax(0,1.7fr)_minmax(235px,.8fr)]">
            <section className="min-w-0">
              <div className="flex items-center justify-between gap-3"><h2 className="font-display text-xl font-extrabold">Шаг {session.currentStep + 1} из {dish.steps.length}</h2><span className="rounded-full bg-terra-50 px-3 py-1 text-xs font-bold text-terra-700">{Math.round(((session.currentStep + 1) / dish.steps.length) * 100)}%</span></div>
              <div className="my-4 flex gap-1" aria-label="Прогресс шагов">{dish.steps.map((_, index) => <button key={index} aria-label={`Перейти к шагу ${index + 1}`} onClick={() => update({ currentStep: index })} className={cn('h-2 flex-1 rounded-full', index <= session.currentStep ? 'bg-terra-500' : 'bg-cream-300')} />)}</div>
              <Card className="flex min-h-[240px] items-center p-6 sm:min-h-[280px] sm:p-8"><p className="font-display text-[clamp(1.4rem,4vw,2.25rem)] font-extrabold leading-snug">{dish.steps[session.currentStep]}</p></Card>
              <details className="mt-4 rounded-2xl border border-cream-300 bg-white p-4 md:hidden"><summary className="cursor-pointer font-bold">Посмотреть ингредиенты</summary><IngredientList rows={ingredientRows} /></details>
              <div className="sticky bottom-0 mt-5 flex gap-2 bg-cream-100 py-3 pb-[max(.75rem,env(safe-area-inset-bottom,0px))]">
                <Button variant="ghost" size="lg" className="flex-1" onClick={() => session.currentStep === 0 ? update({ phase: 'prep' }) : update({ currentStep: session.currentStep - 1 })}><ChevronLeft className="size-5" />Назад</Button>
                <Button size="lg" className="flex-1" onClick={() => session.currentStep === dish.steps.length - 1 ? update({ phase: 'confirm' }) : update({ currentStep: session.currentStep + 1 })}>{session.currentStep === dish.steps.length - 1 ? 'К завершению' : 'Далее'}<ChevronRight className="size-5" /></Button>
              </div>
            </section>
            <aside className="hidden md:block"><Card className="sticky top-6"><h3 className="font-display text-lg font-extrabold">Ингредиенты</h3><IngredientList rows={ingredientRows} /><h3 className="mt-5 font-display text-lg font-extrabold">Шаги</h3><div className="mt-2 grid gap-1">{dish.steps.map((step, index) => <button key={index} className={cn('rounded-lg px-3 py-2 text-left text-xs', index === session.currentStep ? 'bg-terra-50 font-bold text-terra-700' : 'hover:bg-cream-100')} onClick={() => update({ currentStep: index })}>{index + 1}. {step.slice(0, 55)}</button>)}</div></Card></aside>
          </main>
        ) : null}

        <Modal layer="cooking" open={!result?.success && session.phase === 'confirm' && !emptyConfirm} title="Завершение приготовления" onClose={() => { if (!busy) update({ phase: dish.steps.length ? 'steps' : 'prep' }); }} footer={<div className="grid w-full min-w-0 gap-3">
          <p className="text-sm">Использовано ингредиентов: {actual.count} из {dish.ingredients.length}</p>
          <p className="text-sm">По рецепту: {formatCost(cost)} · Фактически: {actual.valid ? formatCost(actualCost) : 'Н/Д'}</p>
          <Button variant="ghost" disabled={busy || !!session.operationId} onClick={() => update({ usage: defaultUsage(dish) })}>Восстановить количество по рецепту</Button>
          <div className="flex gap-2"><Button variant="ghost" disabled={busy} onClick={() => update({ phase: dish.steps.length ? 'steps' : 'prep' })}>К шагам</Button><Button className="min-w-0 flex-1" disabled={busy || (!canWriteOff && !session.operationId)} onClick={() => actual.count || session.operationId ? void finish() : setEmptyConfirm(true)}>{busy ? 'Списываем…' : 'Завершить приготовление'}</Button></div>
        </div>}>
          <p className="text-sm text-ink-soft">Выберите продукты из холодильника и укажите, сколько использовали.</p>
          <div className="mt-4 grid gap-3">{ingredientRows.map(({ ingredient, index, product }) => <div key={index} className={cn('min-w-0 rounded-xl border border-cream-300 p-3', !usage[index].used && 'bg-cream-200 text-ink-muted')}>
            <label className="flex items-start gap-3 font-bold"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-terra-500" disabled={busy || !!session.operationId} checked={usage[index].used} onChange={event => editUsage(index, { used: event.target.checked })} /><span className="min-w-0 break-words">{ingredient.name}</span></label>
            {fridge ? <CookingProductSelect ingredient={ingredient} usage={usage[index]} fridge={fridge} disabled={!usage[index].used || busy || !!session.operationId} onChange={productId => editUsage(index, { productId })} /> : null}
            <p className="my-2 text-xs text-ink-muted">По рецепту: {formatAmount(ingredient.amount)} {ingredient.unit} · Доступно{fridge ? ' в выбранной позиции' : ''}: {formatAmount((fridge ? actual.selected[index] : product)?.amount ?? 0)} {ingredient.unit}</p>
            <label className="flex items-center gap-2 text-sm"><span className="sr-only">Фактически: {ingredient.name}</span><Input aria-label={"Фактически: "+ingredient.name} inputMode="decimal" className="min-w-0 flex-1" disabled={!usage[index].used || busy || !!session.operationId} value={usage[index].used ? usage[index].amount : '0'} aria-invalid={!!actual.errors[index]} aria-describedby={actual.errors[index] ? 'usage-error-'+index : undefined} onChange={event => editUsage(index, { amount: event.target.value })} /><span>{ingredient.unit}</span></label>
            {actual.errors[index] ? <p id={'usage-error-'+index} role="alert" className="mt-2 text-sm text-berry-700">{actual.errors[index]}</p> : null}
          </div>)}</div>
          {actualCost.status !== 'exact' ? <p className="mt-3 text-sm text-ink-muted">Стоимость известна не для всех ингредиентов; неизвестная часть не считается нулём.</p> : null}
          {cookError ? <p role="alert" className="mt-3 text-sm text-berry-700">{cookError}</p> : null}
        </Modal>
        <ConfirmDialog layer="cooking" open={emptyConfirm} title="Завершить без списания?" description="Все ингредиенты исключены. Приготовление будет сохранено без изменения запасов." actions={[{ label: 'Завершить без списания', value: 'finish' }, { label: 'Назад', value: 'back', variant: 'ghost' }]} onResolve={value => { setEmptyConfirm(false); if (value === 'finish') void finish(); }} />
      </div>

      <ConfirmDialog layer="cooking" open={cancelOpen} title="Отменить готовку?" description="Сохранённый прогресс будет удалён. Остатки холодильника не изменятся." actions={[{ label: 'Отменить готовку', value: 'cancel-cooking', variant: 'danger' }, { label: 'Продолжить', value: 'keep', variant: 'ghost' }]} onResolve={(value) => value === 'cancel-cooking' ? cancel() : setCancelOpen(false)} />
    </div>,
    document.body
  );
}

function missingReason(item: CookResult['missing'][number]): string {
  if (item.reason === 'expired') return `продукт просрочен, требуется ${formatAmount(item.need)} ${item.unit}`;
  if (item.reason === 'unit') return `есть в другой единице, требуется ${formatAmount(item.need)} ${item.unit}`;
  if (item.reason === 'short') return `недостаточно: есть ${formatAmount(item.have)} ${item.unit}, требуется ${formatAmount(item.need)} ${item.unit}`;
  return `нет в холодильнике, требуется ${formatAmount(item.need)} ${item.unit}`;
}

function IngredientList({ rows }: { rows: Array<{ ingredient: Dish['ingredients'][number]; enough: boolean; expired: boolean }> }) {
  return <div className="mt-3 divide-y divide-cream-300">{rows.map(({ ingredient, enough, expired }) => <div key={`${ingredient.name}-${ingredient.unit}`} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0 truncate">{ingredient.name}</span><span className={cn('shrink-0 font-bold', expired ? 'text-berry-700' : enough ? 'text-green-700' : 'text-honey-700')}>{ingredient.amount} {ingredient.unit}</span></div>)}</div>;
}
