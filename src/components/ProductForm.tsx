import { useState, type FormEvent, type Ref } from 'react';
import type { Unit } from '../lib/types';
import { formatMoney, productTotalCost } from '../lib/pricing';
import { Field, Input, Select } from './ui';
import IngredientNameInput from './IngredientNameInput';
import type { IngredientSuggestion } from '../lib/suggestions';

export interface ProductFormState {
  name: string;
  amount: string;
  unit: Unit;
  expiresAt: string;
  cost: string;
  priceMode?: 'total' | 'kg';
}

export interface ProductFormProps {
  id: string;
  value: ProductFormState;
  mode: 'create' | 'edit';
  busy?: boolean;
  nameInputRef?: Ref<HTMLInputElement>;
  dateInputRef?: Ref<HTMLInputElement>;
  suggestions?: IngredientSuggestion[];
  onChange: (next: ProductFormState) => void;
  onNameChange: (name: string) => void;
  onSuggestionPick?: (suggestion: IngredientSuggestion) => void;
  onDateChange: (date: string) => void;
  onQuickDate: (days: number) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export default function ProductForm({
  id,
  value,
  mode,
  nameInputRef,
  dateInputRef,
  suggestions = [],
  onChange,
  onNameChange,
  onSuggestionPick,
  onDateChange,
  onSubmit
}: ProductFormProps) {
  const edit = mode === 'edit';
  const perKg = value.unit === 'г' && value.priceMode === 'kg';
  const total = productTotalCost(value.cost, value.amount, value.unit, value.priceMode);
  const priceFields = (
    <div className="grid gap-3">
      {value.unit === 'г' ? <Field label="Как указать цену" htmlFor={id + '-price-mode'}>
        <Select id={id + '-price-mode'} value={perKg ? 'kg' : 'total'} onChange={(event) => {
          const priceMode = event.target.value as 'total' | 'kg';
          const amount = Number(value.amount.replace(',', '.'));
          const price = Number(value.cost.replace(',', '.'));
          const cost = value.cost.trim() && Number.isFinite(price) && amount > 0 && Number.isFinite(amount)
            ? String(Number((priceMode === 'kg' ? price * 1000 / amount : price * amount / 1000).toFixed(4)))
            : '';
          onChange({ ...value, priceMode, cost });
        }}>
          <option value="total">Цена за продукт (всё количество)</option>
          <option value="kg">Цена за килограмм</option>
        </Select>
      </Field> : null}
      <Field label={perKg ? 'Цена за кг, ₽' : edit ? 'Стоимость остатка, ₽' : 'Общая стоимость покупки, ₽'} htmlFor={id + '-cost'}
        hint={edit ? 'Пустое поле сохраняет текущую оценку' : perKg ? 'Укажите стоимость одного килограмма' : 'Стоимость всего указанного количества'}>
        <Input id={id + '-cost'} value={value.cost} inputMode="decimal" placeholder="Необязательно" autoComplete="off" onChange={(event) => onChange({ ...value, cost: event.target.value })} />
      </Field>
      {perKg && total !== null && Number.isFinite(total) && total >= 0 && Number(value.amount.replace(',', '.')) > 0
        ? <p className="text-sm font-semibold text-terra-700">За {value.amount} г: {formatMoney(total)}</p> : null}
    </div>
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);

  return (
    <form
      id={id}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
      onSubmit={onSubmit}
    >
      <div className="min-w-0 sm:col-span-2">
        <Field label="Название продукта" htmlFor={`${id}-name`}>
          <IngredientNameInput
            id={`${id}-name`}
            inputRef={nameInputRef}
            value={value.name}
            placeholder="Например, молоко"
            ariaLabel="Название продукта"
            suggestions={suggestions}
            onChange={onNameChange}
            onPick={(suggestion) => onSuggestionPick ? onSuggestionPick(suggestion) : onChange({ ...value, name: suggestion.name, unit: suggestion.unit })}
          />
        </Field>
      </div>

      <Field label="Количество" htmlFor={`${id}-amount`}>
        <Input
          id={`${id}-amount`}
          value={value.amount}
          inputMode="decimal"
          placeholder="1000"
          autoComplete="off"
          onChange={(event) => onChange({ ...value, amount: event.target.value })}
        />
      </Field>

      <Field label="Единица" htmlFor={`${id}-unit`}>
        <Select
          id={`${id}-unit`}
          value={value.unit}
          onChange={(event) => onChange({ ...value, unit: event.target.value as Unit, priceMode: 'total', cost: perKg ? '' : value.cost })}
        >
          <option value="г">г</option>
          <option value="мл">мл</option>
          <option value="шт">шт</option>
        </Select>
      </Field>

      {edit ? (
        <div className="min-w-0 sm:col-span-2">
          <Field label="Срок годности" htmlFor={`${id}-expires`} hint="Можно оставить пустым — срок не отслеживается.">
            <Input id={`${id}-expires`} ref={dateInputRef} type="date" value={value.expiresAt} onChange={(event) => onDateChange(event.target.value)} />
          </Field>
          <div className="mt-4">
            {priceFields}
          </div>
        </div>
      ) : (
        <div className="sm:col-span-2">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
            className="flex items-center gap-2 py-1 text-left text-sm font-extrabold text-terra-700 transition-colors hover:text-terra-800"
          >
            <span aria-hidden="true" className="text-[11px] leading-none">{advancedOpen ? '▼' : '▶'}</span>
            Указать срок годности и цену
          </button>
          {advancedOpen ? (
          <div className="mt-3 grid gap-4 rounded-xl border border-cream-300 bg-cream-100 p-3 sm:grid-cols-2">
            <Field label="Срок годности" htmlFor={`${id}-expires`} hint="Можно оставить пустым — срок не отслеживается.">
              <Input id={`${id}-expires`} ref={dateInputRef} type="date" value={value.expiresAt} onChange={(event) => onDateChange(event.target.value)} />
            </Field>
            {priceFields}
          </div>
          ) : null}
        </div>
      )}
    </form>
  );
}
