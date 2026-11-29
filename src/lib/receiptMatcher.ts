import { normalizeName } from './availability';
import { cleanReceiptProductName, receiptNameKey, type ParsedReceiptItem } from './receiptParser';
import type { FridgeItem, ProductAlias, ReceiptItem, Unit } from './types';

/**
 * Категории расположены от частных к общим. Сопоставление идёт по очищенному
 * ключу, поэтому бренд, пунктуация, регистр и фасовка не становятся частью
 * названия в холодильнике. Правила намеренно описывают только однозначные
 * продуктовые слова: неизвестная строка должна остаться на ручную проверку.
 */
const PRODUCT_RULES: Array<{ name: string; patterns: RegExp[] }> = [
  { name: 'Филе индейки', patterns: [/(?:филе.*инд|инд.*филе)/i] },
  { name: 'Филе куриное', patterns: [/(?:^|\s)филе(?:\s+\S+){0,3}\s+(?:кур\S*|kyp\S*)(?:\s|$)/i, /(?:^|\s)(?:кур\S*|kyp\S*)(?:\s+\S+){0,3}\s+филе(?:\s|$)/i] },
  { name: 'Грудка куриная', patterns: [/(?:^|\s)грудк\S*(?:\s+\S+){0,2}\s+(?:кур\S*|kyp\S*)/i, /(?:^|\s)(?:кур\S*|kyp\S*)(?:\s+\S+){0,2}\s+грудк/i] },
  { name: 'Бедро куриное', patterns: [/(?:^|\s)(?:бедр|бёдр)\S*(?:\s+\S+){0,2}\s+(?:кур\S*|kyp\S*)/i, /(?:^|\s)(?:кур\S*|kyp\S*)(?:\s+\S+){0,2}\s+(?:бедр|бёдр)/i] },
  { name: 'Фарш куриный', patterns: [/(?:^|\s)фарш(?:\s+\S+){0,2}\s+(?:кур\S*|kyp\S*)/i, /(?:^|\s)(?:кур\S*|kyp\S*)(?:\s+\S+){0,2}\s+фарш/i] },
  { name: 'Печень куриная', patterns: [/(?:^|\s)печен\S*(?:\s+\S+){0,2}\s+(?:кур\S*|kyp\S*)/i, /(?:^|\s)(?:кур\S*|kyp\S*)(?:\s+\S+){0,2}\s+печен/i] },
  { name: 'Масло сливочное', patterns: [/(?:^|\s)масло\s+слив/i] },
  { name: 'Масло растительное', patterns: [/(?:^|\s)масло\s+(?:подсолн|раст|олив)/i, /(?:^|\s)(?:подсолн|раст|олив)\S*\s+масло/i] },
  { name: 'Томатная паста', patterns: [/(?:^|\s)(?:томат\S*\s+паст|паста\s+томат)/i] },
  { name: 'Фасоль консервированная', patterns: [/(?:^|\s)фасол\S*.*(?:консерв|ж б|бан)/i] },

  { name: 'Молоко', patterns: [/(?:^|\s)мол(?:око)?(?:\s|$)/i] },
  { name: 'Кефир', patterns: [/(?:^|\s)кефир\S*/i] },
  { name: 'Творог', patterns: [/(?:^|\s)творог\S*/i] },
  { name: 'Сметана', patterns: [/(?:^|\s)сметан\S*/i] },
  { name: 'Йогурт', patterns: [/(?:^|\s)йогурт\S*/i] },
  { name: 'Ряженка', patterns: [/(?:^|\s)ряженк\S*/i] },
  { name: 'Сыр', patterns: [/(?:^|\s)сыр(?:\s|$)/i] },
  { name: 'Яйца', patterns: [/(?:^|\s)яйц\S*/i] },

  { name: 'Курица', patterns: [/(?:^|\s)(?:куриц\S*|цыпл\S*)(?:\s|$)/i] },
  { name: 'Фарш', patterns: [/(?:^|\s)фарш(?:\s|$)/i] },
  { name: 'Свинина', patterns: [/(?:^|\s)свинин\S*/i] },
  { name: 'Говядина', patterns: [/(?:^|\s)говядин\S*/i] },
  { name: 'Индейка', patterns: [/(?:^|\s)индейк\S*/i] },
  { name: 'Печень', patterns: [/(?:^|\s)печен\S*/i] },
  { name: 'Рыба', patterns: [/(?:^|\s)рыб\S*/i] },
  { name: 'Минтай', patterns: [/(?:^|\s)минта\S*/i] },
  { name: 'Хек', patterns: [/(?:^|\s)хек(?:\s|$)/i] },

  { name: 'Помидоры', patterns: [/(?:^|\s)(?:томат|помидор)\S*/i] },
  { name: 'Огурцы', patterns: [/(?:^|\s)огур\S*/i] },
  { name: 'Картофель', patterns: [/(?:^|\s)картоф\S*/i] },
  { name: 'Морковь', patterns: [/(?:^|\s)морков\S*/i] },
  { name: 'Свёкла', patterns: [/(?:^|\s)(?:свекл|свёкл)\S*/i] },
  { name: 'Капуста', patterns: [/(?:^|\s)капуст\S*/i] },
  { name: 'Кабачки', patterns: [/(?:^|\s)кабач\S*/i] },
  { name: 'Баклажаны', patterns: [/(?:^|\s)баклаж\S*/i] },
  { name: 'Перец', patterns: [/(?:^|\s)перец(?:\s|$)/i] },
  { name: 'Лук', patterns: [/(?:^|\s)лук(?:\s|$)/i] },
  { name: 'Чеснок', patterns: [/(?:^|\s)чеснок\S*/i] },
  { name: 'Укроп', patterns: [/(?:^|\s)укроп\S*/i] },
  { name: 'Петрушка', patterns: [/(?:^|\s)петруш\S*/i] },
  { name: 'Зелень', patterns: [/(?:^|\s)зелен\S*/i] },

  { name: 'Яблоки', patterns: [/(?:^|\s)яблок\S*/i] },
  { name: 'Бананы', patterns: [/(?:^|\s)банан\S*/i] },
  { name: 'Апельсины', patterns: [/(?:^|\s)апельсин\S*/i] },
  { name: 'Лимоны', patterns: [/(?:^|\s)лимон\S*/i] },
  { name: 'Груши', patterns: [/(?:^|\s)груш\S*/i] },
  { name: 'Виноград', patterns: [/(?:^|\s)виноград\S*/i] },

  { name: 'Хлеб', patterns: [/(?:^|\s)хлеб\S*/i] },
  { name: 'Батон', patterns: [/(?:^|\s)батон\S*/i] },
  { name: 'Лаваш', patterns: [/(?:^|\s)лаваш\S*/i] },
  { name: 'Макароны', patterns: [/(?:^|\s)(?:макарон|паста)\S*/i] },
  { name: 'Рис', patterns: [/(?:^|\s)рис(?:\s|$)/i] },
  { name: 'Гречка', patterns: [/(?:^|\s)греч\S*/i] },
  { name: 'Овсяные хлопья', patterns: [/(?:^|\s)(?:овсян\S*\s+хлоп|геркулес)/i] },
  { name: 'Мука', patterns: [/(?:^|\s)мука(?:\s|$)/i] },
  { name: 'Сахар', patterns: [/(?:^|\s)сах\s+песок/i, /(?:^|\s)сахар(?:\s|$)/i] },
  { name: 'Соль', patterns: [/(?:^|\s)соль(?:\s|$)/i] },

  { name: 'Колбаса', patterns: [/(?:^|\s)колбас\S*/i] },
  { name: 'Сосиски', patterns: [/(?:^|\s)сосиск\S*/i] },
  { name: 'Пельмени', patterns: [/(?:^|\s)пельмен\S*/i] },
  { name: 'Драже', patterns: [/(?:^|\s)драже(?:\s|$)/i, /(?:^|\s)m\s+ms(?:\s|$)/i] },
  { name: 'Конфеты', patterns: [/(?:^|\s)конфет\S*/i, /(?:^|\s)(?:кор|kop)\s+(?:кон|koh)(?:\s|$)/i, /(?:^|\s)шок\S*\s+др\S*/i] }
];

export const NON_FOOD = /(?:^|\s)(пакет|подгуз|туалетн|космет|зубн|прокладк|губк|чистящ|моющ|карта лояльности|салфет|бумага туал|шампун|мыло|порошок|гель для|батарей|корм для|сигарет)/i;

export interface FridgeNameNormalizationGroup {
  name: string;
  unit: Unit;
  ids: string[];
}

export function normalizeReceiptProduct(rawName: string): string | null {
  const key = receiptNameKey(cleanReceiptProductName(rawName));
  if (/(сгущ|маринов|солен|рисов.*мук|мук.*рисов|готов|жарен|копчен|варен)/i.test(key)) return null;
  const matched = PRODUCT_RULES.find((rule) => rule.patterns.some((pattern) => pattern.test(key)));
  return matched?.name ?? null;
}

/** Группы уже сохранённых строк, которые можно безопасно привести к общей категории. */
export function planFridgeNameNormalization(fridge: FridgeItem[]): FridgeNameNormalizationGroup[] {
  const groups = new Map<string, FridgeNameNormalizationGroup>();
  for (const item of fridge) {
    const name = normalizeReceiptProduct(item.name);
    if (!name) continue;
    const key = `${normalizeName(name)}|${item.unit}`;
    const group = groups.get(key) ?? { name, unit: item.unit, ids: [] };
    group.ids.push(item.id);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => {
    if (group.ids.length > 1) return true;
    const source = fridge.find((item) => item.id === group.ids[0]);
    return source ? normalizeName(source.name) !== normalizeName(group.name) : false;
  });
}

function matchingFridgeIds(name: string, unit: Unit | null, fridge: FridgeItem[], useCategory: boolean): string[] {
  if (!unit) return [];
  const normalizedTarget = normalizeName(name);
  return fridge
    .filter((item) => {
      if (item.unit !== unit) return false;
      const cleaned = cleanReceiptProductName(item.name);
      if (normalizeName(cleaned) === normalizedTarget) return true;
      return useCategory && normalizeName(normalizeReceiptProduct(cleaned) ?? '') === normalizedTarget;
    })
    .map((item) => item.id);
}

export function calculateFridgeAmount(item: ParsedReceiptItem): { amount: number | null; unit: Unit | null } {
  const token = item.receiptUnit?.toLocaleLowerCase('ru');
  if (item.quantity !== null && ['кг', 'г', 'л', 'мл'].includes(token ?? '')) {
    return { amount: item.quantity * (token === 'кг' || token === 'л' ? 1000 : 1), unit: token === 'кг' ? 'г' : token === 'л' ? 'мл' : token as Unit };
  }
  if (item.packageAmount !== null && item.packageUnit) {
    const explicitMultipack = /\d+\s*[×xх*]\s*\d+\s*(?:г|гр|кг|мл|л|g|kg|ml|l)/i.test(item.rawName);
    return { amount: item.quantity === null ? (explicitMultipack ? item.packageAmount : null) : item.packageAmount * item.quantity, unit: item.packageUnit };
  }
  if (item.quantity !== null) {
    const token = item.receiptUnit?.toLocaleLowerCase('ru');
    if (token === 'кг') return { amount: item.quantity * 1000, unit: 'г' };
    if (token === 'л') return { amount: item.quantity * 1000, unit: 'мл' };
    if (token === 'г' || token === 'мл' || token === 'шт') return { amount: item.quantity, unit: token };
    if (token === 'x' || token === 'х' || token === '*') return { amount: item.quantity, unit: 'шт' };
  }
  return { amount: null, unit: null };
}

function knownProductAmount(name: string, amount: { amount: number | null; unit: Unit | null }, parsed: ParsedReceiptItem, fridge: FridgeItem[]) {
  if (parsed.packageAmount !== null || !['шт','уп','упаковка'].includes(parsed.receiptUnit ?? '')) return amount;
  if (fridge.some(item => normalizeName(item.name) === normalizeName(name) && item.unit === amount.unit)) return amount;
  const unit: Unit | null = /^(молоко|кефир|сливки|ряженка|сок|масло растительное)$/i.test(name) ? 'мл'
    : /^(творог|сахар|рис|мука|масло сливочное|филе|картофель|огурцы|помидоры|сыр|сметана)/i.test(name) ? 'г' : null;
  return unit ? { amount: null, unit } : amount;
}

export function matchReceiptItem(
  parsed: ParsedReceiptItem,
  aliases: ProductAlias[],
  fridge: FridgeItem[],
  store: string | null = null
): ReceiptItem {
  const key = receiptNameKey(parsed.rawName);
  const alias = aliases.find((item) => item.rawNameKey === key && item.store === store)
    ?? aliases.find((item) => item.rawNameKey === key && item.store === null);
  let amount = alias?.packageAmount && alias.packageUnit && !['кг', 'г', 'л', 'мл'].includes(parsed.receiptUnit ?? '')
    ? { amount: parsed.quantity === null ? null : alias.packageAmount * parsed.quantity, unit: alias.packageUnit }
    : calculateFridgeAmount(parsed);

  if (alias) {
    if (!alias.packageAmount) amount = knownProductAmount(alias.productName, amount, parsed, fridge);
    const fridgeIds = matchingFridgeIds(alias.productName, amount.unit, fridge, false);
    return {
      packageAmount: alias.packageAmount, packageUnit: alias.packageUnit,
      lineNumber: parsed.lineNumber,
      rawName: parsed.rawName, discountAmount: parsed.discountAmount,
      normalizedName: alias.productName,
      receiptQuantity: parsed.quantity,
      receiptUnit: parsed.receiptUnit,
      fridgeAmount: amount.amount,
      fridgeUnit: amount.unit,
      unitPrice: parsed.unitPrice,
      totalPrice: parsed.totalPrice,
      matchedFridgeIds: fridgeIds,
      classification: NON_FOOD.test(parsed.rawName) ? 'nonfood' : 'food',
      includeInFridge: !NON_FOOD.test(parsed.rawName),
      matchStatus: 'alias',
      needsReview: amount.amount === null || amount.unit === null
    };
  }

  const cleanedName = cleanReceiptProductName(parsed.rawName);
  const category = normalizeReceiptProduct(cleanedName);
  const exact = fridge.find(item => item.unit === amount.unit && normalizeName(item.name) === normalizeName(cleanedName));
  const normalized = exact?.name ?? category ?? cleanedName;
  amount = knownProductAmount(normalized, amount, parsed, fridge);
  const fridgeIds = matchingFridgeIds(normalized, amount.unit, fridge, category !== null);
  const status = fridgeIds.length ? 'fridge' : category ? 'normalized' : 'unmatched';
  return {
    packageAmount: parsed.packageAmount, packageUnit: parsed.packageUnit,
    lineNumber: parsed.lineNumber,
    rawName: parsed.rawName,
    normalizedName: normalized,
    receiptQuantity: parsed.quantity,
    receiptUnit: parsed.receiptUnit,
    fridgeAmount: amount.amount,
    fridgeUnit: amount.unit,
    unitPrice: parsed.unitPrice,
    totalPrice: parsed.totalPrice,
    matchedFridgeIds: fridgeIds,
    classification: NON_FOOD.test(parsed.rawName) ? 'nonfood' : category || exact ? 'food' : 'unknown',
    includeInFridge: !NON_FOOD.test(parsed.rawName),
    matchStatus: status,
    needsReview: status === 'unmatched' || amount.amount === null || amount.unit === null
  };
}

/** Причины основаны на извлечённых данных, без искусственных процентов уверенности. */
export function receiptReviewReasons(item: ReceiptItem): string[] {
  if (!item.includeInFridge) return [];
  const reasons: string[] = [];
  if (item.matchStatus === 'unmatched') reasons.push('Неизвестное название');
  if (!item.normalizedName.trim()) reasons.push('Не заполнено название');
  if (item.fridgeAmount === null || !Number.isFinite(item.fridgeAmount) || item.fridgeAmount <= 0) reasons.push('Неизвестное количество');
  if (!item.fridgeUnit) reasons.push('Неизвестная единица измерения');
  if (item.totalPrice === null) reasons.push('Стоимость неизвестна');
  else if (!Number.isFinite(item.totalPrice) || item.totalPrice < 0 || Math.abs(item.totalPrice * 100 - Math.round(item.totalPrice * 100)) > 0.000001) reasons.push('Некорректная стоимость');
  if (item.unitPrice !== null && item.receiptQuantity !== null && item.totalPrice !== null
      && Math.abs(Math.round(item.unitPrice * item.receiptQuantity * 100) - Math.round(item.totalPrice * 100)) > 2) {
    reasons.push('Несовпадение арифметики: проверьте скидку или ошибку OCR');
  }
  return reasons;
}

export function planReceiptImport(items: ReceiptItem[], fridge: FridgeItem[]) {
  const receiptTargetKey = (name: string) => name.trim().toLocaleLowerCase('ru');
  const groups = new Map<string, { name: string; exists: boolean; unit: Unit | null; before: number; purchased: number; after: number; action: string; cost: number; costComplete: boolean }>();
  const errors: string[] = [];
  for (const item of items.filter(i => i.includeInFridge)) {
    const key = receiptTargetKey(item.normalizedName) + '|' + item.fridgeUnit;
    const action = item.action ?? 'sum';
    const before = fridge.filter(f => receiptTargetKey(f.name) === receiptTargetKey(item.normalizedName) && f.unit === item.fridgeUnit).reduce((n,f) => n+f.amount,0);
    const exists = fridge.some(f => receiptTargetKey(f.name) === receiptTargetKey(item.normalizedName) && f.unit === item.fridgeUnit);
    const group = groups.get(key) ?? { exists, name: item.normalizedName, unit: item.fridgeUnit, before, purchased: 0, after: before, action, cost: 0, costComplete: true };
    if (group.action !== action) errors.push('Согласуйте действия для продукта «' + item.normalizedName + '»');
    if (action === 'create' && exists) errors.push('Продукт «' + item.normalizedName + '» уже есть');
    group.purchased += item.fridgeAmount ?? 0;
    group.cost += Math.round((item.totalPrice ?? 0) * 100) / 100;
    group.costComplete &&= item.totalPrice !== null;
    group.after = action === 'keep' ? before : action === 'sum' ? before + group.purchased : group.purchased;
    groups.set(key,group);
  }
  return { rows: [...groups.values()], errors: [...new Set(errors)] };
}

/** Bounded edit distance offers suggestions only; it never authorizes a match. */
export function suggestReceiptProducts(name: string, fridge: FridgeItem[]): FridgeItem[] {
  const target=normalizeName(cleanReceiptProductName(name));
  if (!target || target.length>80) return [];
  return fridge.map(product => {
    const candidate=normalizeName(product.name); let previous=Array.from({length:candidate.length+1},(_,i)=>i);
    for(let i=1;i<=target.length;i++) { const current=[i]; for(let j=1;j<=candidate.length;j++) current[j]=Math.min(current[j-1]+1,previous[j]+1,previous[j-1]+(target[i-1]===candidate[j-1]?0:1)); previous=current; }
    return { product, distance:previous[candidate.length] };
  }).filter(item => item.distance<=Math.max(1,Math.floor(target.length/4))).sort((a,b)=>a.distance-b.distance).slice(0,3).map(item=>item.product);
}
