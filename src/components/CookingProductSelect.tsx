import { Select } from './ui';
import { cookingProducts, selectedCookingProduct, type CookingUsage } from '../lib/cookingUsage';
import { ingredientNameKey } from '../lib/availability';
import { formatAmount } from '../lib/format';
import type { DishIngredient, FridgeItem } from '../lib/types';

export default function CookingProductSelect({ ingredient, usage, fridge, disabled, onChange }: {
  ingredient: DishIngredient; usage: CookingUsage; fridge: FridgeItem[]; disabled: boolean; onChange: (productId: string) => void;
}) {
  const products = cookingProducts(ingredient.name, ingredient.unit, fridge);
  const selected = selectedCookingProduct(ingredient.name, ingredient.unit, usage, fridge);
  return <label className="my-3 block min-w-0 text-sm">
    <span className="mb-1 block font-semibold">Из холодильника: {ingredient.name}</span>
    <Select aria-label={`Из холодильника: ${ingredient.name}`} className="w-full min-w-0" disabled={disabled}
      value={selected?.id ?? ''} onChange={event => onChange(event.target.value)}>
      <option value="">{products.length ? 'Выберите продукт' : 'Нет подходящих продуктов'}</option>
      {products.map(item => <option value={item.id} key={item.id}>{item.name} — {formatAmount(item.amount)} {item.unit}{item.expiresAt ? ` · до ${item.expiresAt}` : ''}</option>)}
    </Select>
    {products.length > 1 || (selected && selected.name !== ingredient.name) ? <span className="mt-1 block text-xs text-ink-muted">Группа «{ingredientNameKey(ingredient.name)}». Будет списан выбранный продукт. Убедитесь, что он подходит для блюда.</span> : null}
  </label>;
}
