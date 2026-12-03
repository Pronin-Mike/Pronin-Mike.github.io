import { Minus, Plus } from 'lucide-react';

export default function ServingsControl({ value, onChange, compact = false }: { value: number; onChange: (value: number) => void; compact?: boolean }) {
  return (
    <div className={`flex shrink-0 items-center ${compact ? "gap-1" : "gap-2"} rounded-[11px] border border-cream-300 bg-white px-3 py-1`}>
      <label htmlFor="recipe-servings" className={`text-sm font-bold text-ink-soft ${compact ? "max-[360px]:sr-only" : ""}`}>Порций</label>
      <button type="button" aria-label="Уменьшить количество порций" disabled={value <= 1} onClick={() => onChange(value - 1)} className="grid size-9 place-items-center rounded-lg text-terra-700 hover:bg-terra-50 disabled:opacity-40"><Minus className="size-4" /></button>
      <input id="recipe-servings" type="number" min={1} max={100} step={1} value={value} onChange={(event) => {
        const next = Number(event.target.value);
        if (Number.isInteger(next) && next >= 1 && next <= 100) onChange(next);
      }} className="min-h-9 w-14 rounded-lg border border-cream-300 text-center font-bold text-ink" />
      <button type="button" aria-label="Увеличить количество порций" disabled={value >= 100} onClick={() => onChange(value + 1)} className="grid size-9 place-items-center rounded-lg text-terra-700 hover:bg-terra-50 disabled:opacity-40"><Plus className="size-4" /></button>
    </div>
  );
}
