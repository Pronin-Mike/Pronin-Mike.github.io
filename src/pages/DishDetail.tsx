import CaloriesBadge from '../components/CaloriesBadge';
import DishPhoto from '../components/DishPhoto';
import { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ServingsControl from '../components/ServingsControl';
import { parseServings, scaleDish } from '../lib/servings';
import { defaultUsage, evaluateUsage, type CookingUsage, type CookUsageInput } from '../lib/cookingUsage';
import CookingProductSelect from '../components/CookingProductSelect';
import Modal from '../components/Modal';
import { ArrowLeft, Clock, Pencil, Play, ShoppingCart, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ConfirmDialog from '../components/ConfirmDialog';
import CookingMode from '../components/CookingMode';
import { IngredientViewRow } from '../components/IngredientRow';
import { SkeletonRows } from '../components/Loading';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, SectionTitle } from '../components/ui';
import { useCookbook } from '../hooks/useCookbook';
import * as api from '../lib/api';
import { checkDish, fridgeKey, missingText, normalizeName } from '../lib/availability';
import { formatTime, sectionEmoji } from '../lib/format';
import { getExpiryStatus } from '../lib/shelfLife';
import { recipeCost, formatCost, recipeIngredientCost } from '../lib/pricing';
import { clearCookingSession, createCookingSession, loadCookingSession, reconcileCookingSession, saveCookingSession, type CookingSession } from '../lib/cookingSession';

/* ============================================================================
 * DishDetail.tsx — просмотр рецепта и кнопка «Приготовить»
 * (вызывает RPC cook_dish, см. api.ts).
 * ========================================================================== */

export default function DishDetail() {
  const { sectionId = '', dishId = '' } = useParams<{ sectionId: string; dishId: string }>();
  const { sections, dishes, fridge, fridgeIndex, priceIndex, loading, error, reload, reloadFridge, cook } = useCookbook();
  const toast = useToast();
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const servings = parseServings(searchParams.get('servings'));
  const setServings = (next: number) => {
    if (quickOperationId) return;
    const params = new URLSearchParams(searchParams);
    if (next === 1) params.delete('servings'); else params.set('servings', String(next));
    setSearchParams(params, { replace: true, state: location.state });
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [sessionConflictOpen, setSessionConflictOpen] = useState(false);
  const [quickConfirmOpen, setQuickConfirmOpen] = useState(false);
  const [quickOperationId, setQuickOperationId] = useState<string | null>(null);
  const [quickUsage, setQuickUsage] = useState<CookingUsage[]>([]);
  const [quickSubmitted, setQuickSubmitted] = useState<CookUsageInput[] | null>(null);
  const quickInFlight = useRef(false);
  const [cookingSession, setCookingSession] = useState<CookingSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [addingShopping, setAddingShopping] = useState(false);

  const baseDish = useMemo(() => dishes.find((item) => item.id === dishId) ?? null, [dishes, dishId]);
  const dish = useMemo(() => baseDish ? scaleDish(baseDish, servings) : null, [baseDish, servings]);
  const quickValues = dish ? defaultUsage(dish).map((item, index) => ({ ...item, productId: quickUsage[index]?.productId })) : [];
  const quickActual = dish ? evaluateUsage(dish, quickValues, fridgeIndex, fridge) : null;
  const cookServings = (id: string, operationId: string, usage?: CookUsageInput[]) => {
    if (!usage && servings === 1) return cook(id, operationId);
    const scaledUsage = usage ?? (dish ? evaluateUsage(dish, defaultUsage(dish), fridgeIndex).payload : undefined);
    return cook(id, operationId, scaledUsage?.map((item) => ({
      ...item, recipe_amount: baseDish?.ingredients[item.index]?.amount ?? item.recipe_amount
    })));
  };
  const availability = useMemo(
    () => (dish ? checkDish(dish, fridgeIndex) : null),
    [dish, fridgeIndex]
  );
  const section = sections.find((item) => item.id === (dish?.sectionId ?? sectionId));
  const cost = useMemo(() => dish ? recipeCost(dish, fridgeIndex, priceIndex) : null, [dish, fridgeIndex, priceIndex]);

  const startCooking = () => {
    if (!dish) return;
    const existing = loadCookingSession();
    if (!existing) {
      const created = saveCookingSession(createCookingSession(dish));
      setCookingSession(created);
      return;
    }
    if (existing.dishId === dish.id) {
      const restored = saveCookingSession(reconcileCookingSession(existing, dish));
      setCookingSession(restored);
      return;
    }
    setSessionConflictOpen(true);
  };

  const handleQuickCook = async () => {
    if (!dish || quickInFlight.current) return;
    const submitted = quickSubmitted ?? quickActual?.payload;
    if (!submitted || (!quickActual?.valid && !quickSubmitted)) return;
    quickInFlight.current = true;
    const operationId = quickOperationId ?? crypto.randomUUID();
    setQuickOperationId(operationId);
    setBusy(true);
    try {
      setQuickSubmitted(submitted);
      const result = await cookServings(dish.id, operationId, submitted);
      if (!result.success) {
        setQuickOperationId(null);
        setQuickSubmitted(null);
        toast.show(result.message ?? `Не удалось списать: ${missingText(result.missing)}`, 'error');
        return;
      }
      setQuickOperationId(null);
      setQuickSubmitted(null);
      setQuickConfirmOpen(false);
      toast.show(`«${dish.title}» приготовлено. Списано на ${result.costComplete ? '' : '≈ '}${(result.cost ?? 0).toFixed(2)} ₽.`, 'success');
    } catch (caught) {
      toast.show(caught instanceof Error ? `${caught.message}. Повтор использует тот же идентификатор операции.` : 'Не удалось подтвердить списание', 'error');
    } finally {
      quickInFlight.current = false;
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!dish) return;
    setDeleteConfirmOpen(false);
    setBusy(true);
    try {
      await api.deleteDish(dish.id);
      toast.show(`«${dish.title}» удалено.`, 'info');
      navigate(`/recipes?section=${dish.sectionId}`, { replace: true });
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : 'Не удалось удалить блюдо', 'error');
    } finally {
      setBusy(false);
    }
  };

  const backLink = (
    <Link
      to={typeof location.state?.recipesReturnTo === 'string' && /^\/recipes(?:\?|$)/.test(location.state.recipesReturnTo) ? location.state.recipesReturnTo : `/recipes?section=${dish?.sectionId ?? sectionId}${servings > 1 ? `&servings=${servings}` : ''}`}
      className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-terra-600"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      К рецептам
    </Link>
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        {backLink}
        <SkeletonRows count={4} />
      </div>
    );
  }

  if (error && !dish) {
    return (
      <div className="flex flex-col gap-4">
        {backLink}
        <Card className="flex flex-col items-start gap-3">
          <h1 className="font-display text-xl text-ink">Не удалось загрузить рецепт</h1>
          <p className="text-sm text-ink-soft">{error}</p>
          <Button onClick={() => void reload()}>Повторить</Button>
        </Card>
      </div>
    );
  }

  if (!dish || !availability) {
    return (
      <div className="flex flex-col gap-4">
        {backLink}
        <Card className="flex flex-col items-center gap-3 py-10 text-center">
          <span className="text-4xl" aria-hidden="true">
            🤷
          </span>
          <SectionTitle>Блюдо не найдено</SectionTitle>
          <p className="text-sm text-ink-soft">Возможно, оно было удалено.</p>
          <Link
            to="/recipes"
            className="inline-flex min-h-11 items-center rounded-full bg-terra-500 px-4 font-semibold text-white"
          >
            К списку рецептов
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 animate-rise-in">
      {backLink}

      <Card className="p-5">
        <div className="grid gap-5 md:grid-cols-[minmax(220px,360px)_1fr]">
          <DishPhoto path={dish.imagePath} title={dish.title} className="rounded-2xl" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl leading-tight text-ink">{dish.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{section ? `${sectionEmoji(section.id)} ${section.title}` : dish.sectionId}</Badge>
              {dish.timeMin ? (
                <Badge tone="neutral">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {formatTime(dish.timeMin)}
                </Badge>
              ) : null}
              <Badge tone={availability.available ? 'ok' : 'error'}>
                {availability.available
                  ? '✅ Всё есть'
                  : `🛒 Не хватает: ${availability.missingText}`}
              </Badge>
              <CaloriesBadge calories={dish.calories} />
              {cost ? <Badge tone="neutral">Оценка: {formatCost(cost)}</Badge> : null}
            </div>
            <p className="mt-2 text-xs text-ink-muted">Стоимость по остаткам в холодильнике. Для закончившихся продуктов — последняя известная цена покупки.</p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <ServingsControl value={servings} onChange={setServings} />
          <p className="text-sm text-ink-muted">Базовый рецепт рассчитан на 1 порцию</p>
        </div>
        <SectionTitle count={availability.total}>
          Ингредиенты · {availability.ready} из {availability.total} есть
        </SectionTitle>
        <ul className="mt-3 flex flex-col gap-2">
          {dish.ingredients.map((ingredient) => {
            const missing = availability.missing.find(
              (item) =>
                normalizeName(item.name) === normalizeName(ingredient.name) &&
                item.unit === ingredient.unit
            );
            const product = fridgeIndex.get(fridgeKey(ingredient.name, ingredient.unit));
            const expiresAt =
              product && getExpiryStatus(product.expiresAt) === 'expired' ? product.expiresAt : null;
            return (
              <IngredientViewRow
                key={`${ingredient.name}-${ingredient.unit}-${ingredient.sortOrder}`}
                ingredient={ingredient}
                missing={missing}
                expiresAt={expiresAt}
                cost={recipeIngredientCost(ingredient, fridgeIndex, priceIndex)}
              />
            );
          })}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={!dish.ingredients.length || !session || addingShopping} onClick={async () => {
            if (!session) return;
            setAddingShopping(true);
            try {
              await api.addShoppingIngredients(dish.ingredients);
              toast.show(`Ингредиенты добавлены в список покупок (порций: ${servings}).`, 'success');
            } catch (error) { toast.show(error instanceof Error ? error.message : 'Не удалось сохранить список покупок', 'error'); }
            finally { setAddingShopping(false); }
          }}><ShoppingCart className="size-4" aria-hidden="true" />В список покупок</Button>
          <Link to="/shopping" className="text-sm font-semibold text-terra-600">Открыть список</Link>
        </div>
      </Card>

      {dish.steps.length > 0 ? (
        <Card>
          <SectionTitle>Как готовить</SectionTitle>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] leading-relaxed text-ink">
            {dish.steps.map((step, index) => (
              <li key={index} className="marker:font-bold marker:text-terra-500">
                {step}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {dish.notes ? (
        <Card className="bg-cream-50">
          <SectionTitle>Заметки</SectionTitle>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-ink-soft">{dish.notes}</p>
        </Card>
      ) : null}

      <div className="sticky bottom-20 z-10 grid grid-cols-2 gap-2 rounded-2xl border border-cream-300 bg-white/95 p-3 shadow-lift backdrop-blur md:static md:flex md:flex-wrap md:border-0 md:bg-transparent md:p-0 md:shadow-none">
        <Button
          variant="olive"
          size="lg"
          className="h-full min-w-0 px-2 text-center leading-tight md:h-auto md:w-auto md:px-5"
          onClick={startCooking}
        >
          <Play className="size-4" />Начать готовить
        </Button>

        <Button variant={availability.available ? 'olive' : 'ghost'} size="lg" className="h-full min-w-0 px-2 text-center leading-tight md:h-auto md:w-auto md:px-5" disabled={!availability.available || busy} title={availability.available ? 'Потребуется подтверждение списания' : `Не хватает: ${availability.missingText}`} onClick={() => setQuickConfirmOpen(true)}>
          Приготовить сразу
        </Button>

        <Link
          to={`/dish/${dish.id}/edit`}
          className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-[10px] border border-cream-300 bg-white px-2 text-center font-semibold leading-tight text-ink-soft transition hover:bg-cream-100 md:w-auto md:px-4"
        >
          <Pencil className="size-4" aria-hidden="true" />
          Редактировать
        </Link>

        <Button variant="ghost" size="lg" className="h-full min-w-0 px-2 text-berry-500 md:h-auto md:w-auto md:px-5" onClick={() => setDeleteConfirmOpen(true)}>
          <Trash2 className="size-4" aria-hidden="true" />
          Удалить
        </Button>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Удалить блюдо?"
        description={`«${dish.title}» будет удалено вместе с ингредиентами. Это действие нельзя отменить.`}
        busy={busy}
        actions={[
          { label: 'Удалить', value: 'delete', variant: 'danger' },
          { label: 'Отмена', value: 'cancel', variant: 'ghost' }
        ]}
        onResolve={(value) => {
          if (value === 'delete') void handleDelete();
          else setDeleteConfirmOpen(false);
        }}
      />

      <Modal open={quickConfirmOpen} title="Приготовить сразу?" onClose={() => { if (!busy) setQuickConfirmOpen(false); }}
        footer={<><Button disabled={busy || (!quickActual?.valid && !quickSubmitted)} onClick={() => void handleQuickCook()}>Подтвердить списание</Button><Button variant="ghost" disabled={busy} onClick={() => setQuickConfirmOpen(false)}>Отмена</Button></>}>
        <p className="text-sm text-ink-soft">Выберите, какие продукты использовали для «{dish.title}». Порций: {servings}.</p>
        {dish.ingredients.map((ingredient, index) => <div key={index} className="mt-3 rounded-xl border border-cream-300 p-3">
          <p className="font-semibold">{ingredient.name} · {ingredient.amount} {ingredient.unit}</p>
          <CookingProductSelect ingredient={ingredient} usage={quickValues[index]} fridge={fridge} disabled={busy || !!quickOperationId}
            onChange={productId => setQuickUsage(quickValues.map((item, i) => i === index ? { ...item, productId } : item))} />
          {quickActual?.errors[index] ? <p role="alert" className="text-sm text-berry-700">{quickActual.errors[index]}</p> : null}
        </div>)}
        <p className="mt-3 text-sm">Стоимость выбранных продуктов: {quickActual?.valid ? formatCost(quickActual.cost) : 'Н/Д'}</p>
      </Modal>

      <ConfirmDialog
        open={sessionConflictOpen}
        title="Уже идёт другая готовка"
        description={`Сохранена незавершённая готовка «${loadCookingSession()?.dishTitle ?? 'другого рецепта'}».`}
        actions={[{ label: 'Продолжить предыдущую', value: 'continue', variant: 'primary' }, { label: 'Отменить её и начать новую', value: 'replace', variant: 'danger' }, { label: 'Вернуться', value: 'back', variant: 'ghost' }]}
        onResolve={(value) => {
          setSessionConflictOpen(false);
          if (value === 'continue') {
            const previous = loadCookingSession();
            const previousDish = dishes.find((item) => item.id === previous?.dishId);
            if (previousDish) navigate(`/${previousDish.sectionId}/${previousDish.id}`);
            else toast.show('Сохранённый рецепт больше не существует. Отмените старую сессию, чтобы начать новую.', 'warning');
          }
          if (value === 'replace') {
            clearCookingSession();
            const created = saveCookingSession(createCookingSession(dish));
            setCookingSession(created);
          }
        }}
      />

      {cookingSession ? <CookingMode dish={dish} priceIndex={priceIndex} fridge={fridge} fridgeIndex={fridgeIndex} initialSession={cookingSession} onCook={cookServings} onRefresh={reloadFridge} onClose={() => setCookingSession(null)} onCompleted={() => { setCookingSession(null); toast.show('Готовка завершена, продукты списаны.', 'success'); }} onCancelled={() => { setCookingSession(null); toast.show('Готовка отменена. Запасы не изменены.', 'info'); }} /> : null}
    </div>
  );
}
