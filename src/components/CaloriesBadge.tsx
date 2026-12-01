import { Flame } from 'lucide-react';

export default function CaloriesBadge({ calories }: { calories?: number | null }) {
  if (calories == null || !Number.isFinite(calories) || calories < 0) return null;
  return (
    <span title="Калорийность на одну порцию" className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-terra-200 bg-terra-50 px-2.5 py-1 text-terra-700">
      <Flame className="size-3.5" aria-hidden="true" />
      <span className="font-display text-sm font-extrabold tabular-nums">{calories.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}</span>
      <span className="text-[10px] font-semibold">ккал / порц.</span>
    </span>
  );
}
