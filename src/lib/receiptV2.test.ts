import { describe, expect, it } from 'vitest';
import { calculateFridgeAmount, matchReceiptItem, normalizeReceiptProduct, planReceiptImport, receiptReviewReasons } from './receiptMatcher';
import { extractPackage, parseReceipt, receiptKey, receiptNameKey } from './receiptParser';

describe('ежедневный импорт чеков', () => {
  it.each([
    ['МОЛОКО 930МЛ', 2, 'шт', 1860, 'мл'],
    ['ТВОРОГ 180Г', 3, 'шт', 540, 'г'],
    ['ЯЙЦО 10ШТ', 2, 'шт', 20, 'шт'],
    ['САХАР 1КГ', 2, 'шт', 2000, 'г'],
    ['КАРТОФЕЛЬ ВЕС', 1.245, 'кг', 1245, 'г'],
    ['СОК 0,95Л', 2, 'шт', 1900, 'мл'],
    ['МАСЛО СЛИВ. 180Г', 1, 'шт', 180, 'г'],
    ['КАРТОФЕЛЬ 1КГ', 1.245, 'кг', 1245, 'г'],
    ['МОЛОКО 930МЛ', 1.86, 'л', 1860, 'мл'],
    ['ТВОРОГ 180Г', 540, 'г', 540, 'г']
  ])('%s: количество и базовая единица', (name, quantity, receiptUnit, amount, unit) => {
    const pack = extractPackage(name as string);
    expect(calculateFridgeAmount({ lineNumber: 1, rawName: name as string, rawText: '', quantity: quantity as number,
      receiptUnit: receiptUnit as string, packageAmount: pack.amount, packageUnit: pack.unit, unitPrice: null, totalPrice: null, confidence: 'medium' })).toEqual({ amount, unit });
  });
  it.each(['2×180 г','2*180г','2x180 g'])('мультиупаковка %s', text => {
    expect(extractPackage(text)).toEqual({ amount: 360, unit: 'г' });
  });
  it.each(['180 гр','180 грамм','180 g'])('вариант граммов %s', text => {
    expect(extractPackage(text)).toEqual({ amount: 180, unit: 'г' });
  });
  it.each(['МОЛОКО СГУЩЕННОЕ', 'ОГУРЦЫ МАРИНОВАННЫЕ', 'РИСОВАЯ МУКА', 'КУРИЦА ЖАРЕНАЯ'])('не объединяет несовместимые продукты %s', name => {
    expect(normalizeReceiptProduct(name)).toBeNull();
  });
  it('магазинный алиас приоритетнее универсального независимо от порядка', () => {
    const parsed = parseReceipt('БРЕНД 2 x 50,00 100,00').items[0];
    const base = { id: 'a', rawNameKey: receiptNameKey(parsed.rawName), packageAmount: 180, packageUnit: 'г' as const };
    const result = matchReceiptItem(parsed, [{ ...base, store: null, productName: 'Творог' }, { ...base, store: 'В1', productName: 'Сыр' }], [], 'В1');
    expect(result.normalizedName).toBe('Сыр'); expect(result.fridgeAmount).toBe(360);
  });
  it('алиас не переносит количество упаковок из предыдущего чека', () => {
    const parsed = parseReceipt('БРЕНД 3 x 50,00 150,00').items[0];
    const result = matchReceiptItem(parsed, [{ id: 'a', rawNameKey: receiptNameKey(parsed.rawName), store: null, productName: 'Творог', packageAmount: 180, packageUnit: 'г' }], []);
    expect(result.fridgeAmount).toBe(540);
  });
  it.each(['ПОДГУЗНИКИ','ТУАЛЕТНАЯ БУМАГА','САЛФЕТКИ','ШАМПУНЬ','ГУБКА ХОЗЯЙСТВЕННАЯ'])('исключает %s, сохраняя стоимость', name => {
    const result = matchReceiptItem(parseReceipt(`${name} 1 x 50,00 50,00`).items[0], [], []);
    expect(result.includeInFridge).toBe(false); expect(result.totalPrice).toBe(50);
  });
  it('не угадывает неизвестное количество и название', () => {
    const result = matchReceiptItem(parseReceipt('НЕИЗВЕСТНЫЙ ТОВАР 50,00').items[0], [], []);
    expect(result.needsReview).toBe(true); expect(result.fridgeAmount).toBeNull();
  });
  it('отвергает неполный или повреждённый фискальный ключ', () => {
    expect(receiptKey({ fiscalFn: '123', fiscalFd: '1234', fiscalFp: '1234' })).toBeNull();
    expect(receiptKey({ fiscalFn: '9280440300123456', fiscalFd: null, fiscalFp: '1234' })).toBeNull();
  });
  it('не завершает парсинг после скидки посередине чека', () => {
    expect(parseReceipt('МОЛОКО 1Л 1 x 80,00 80,00\nСКИДКА: 5,00\nСАХАР 1КГ 1 x 60,00 60,00\nИТОГО 140,00').items).toHaveLength(2);
  });
});

describe('план и причины проверки', () => {
  const milk = () => matchReceiptItem(parseReceipt('МОЛОКО 930МЛ 2 x 90,00 180,00').items[0], [], []);
  const fridge = [{ id:'f',name:'Молоко',amount:500,unit:'мл' as const,updatedAt:null,expiresAt:null }];
  it('суммирует несколько строк в предпросмотре', () => expect(planReceiptImport([milk(),milk()],fridge).rows[0].after).toBe(4220));
  it('замена учитывает все строки покупки', () => expect(planReceiptImport([{...milk(),action:'replace'},{...milk(),action:'replace'}],fridge).rows[0].after).toBe(3720));
  it('сохранение остатка не добавляет покупку', () => expect(planReceiptImport([{...milk(),action:'keep'}],fridge).rows[0].after).toBe(500));
  it('выявляет конфликтующие решения', () => expect(planReceiptImport([{...milk(),action:'replace'},milk()],fridge).errors).toHaveLength(1));
  it('не создаёт повторный продукт под тем же именем и единицей', () => expect(planReceiptImport([{...milk(),action:'create'}],fridge).errors).toHaveLength(1));
  it('не считает неизвестную стоимость достоверным нулём', () => expect(planReceiptImport([{...milk(),totalPrice:null}],fridge).rows[0].costComplete).toBe(false));
  it('просит размер неизвестной упаковки молока', () => {
    const item=matchReceiptItem(parseReceipt('МОЛОКО 2 шт x 90,00 180,00').items[0],[],[]);
    expect(item.fridgeAmount).toBeNull(); expect(item.fridgeUnit).toBe('мл'); expect(item.needsReview).toBe(true);
  });
  it('не маркирует арифметическую ошибку процентом уверенности', () => {
    expect(receiptReviewReasons({...milk(),totalPrice:1})).toContain('Несовпадение арифметики: проверьте скидку или ошибку OCR');
  });
});

it('не подставляет одну упаковку при неизвестном количестве покупки', () => {
  const item=matchReceiptItem(parseReceipt('МОЛОКО 930МЛ 90,00').items[0],[],[]);
  expect(item.fridgeAmount).toBeNull(); expect(item.needsReview).toBe(true);
});
