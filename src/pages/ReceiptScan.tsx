import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, FileText, History, ScanLine, Trash2, Upload } from 'lucide-react';
import * as api from '../lib/api';
import { matchReceiptItem, normalizeReceiptProduct, receiptReviewReasons, planReceiptImport, suggestReceiptProducts } from '../lib/receiptMatcher';
import { parseReceipt, receiptKey, type ParsedReceipt, type ReceiptStore } from '../lib/receiptParser';
import { extractPdfText, recognizeImage, recognizePdfPages, type RecognitionProgress } from '../lib/receiptOcr';
import { supabase } from '../lib/supabase';
import { defaultExpiresAt } from '../lib/shelfLife';
import type { FridgeItem, ProductAlias, Receipt, ReceiptConflictMode, ReceiptItem, ReceiptSource, Unit } from '../lib/types';
import { useToast } from '../components/Toast';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import { Badge, Button, Card, Field, Input, Select, Textarea } from '../components/ui';

const STORES: ReceiptStore[] = ['Пятёрочка', 'В1', 'Перекрёсток', 'ДА!', 'Другой магазин'];

function money(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)} ₽`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось обработать чек';
}

export default function ReceiptScan() {
  const toast = useToast();
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const recognitionAbort = useRef<AbortController | null>(null);
  const importLock = useRef(false);
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [recoverable, setRecoverable] = useState<string | null>(null);
  const [reviewedTotals, setReviewedTotals] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedReceipt | null>(null);
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [store, setStore] = useState<ReceiptStore>('Другой магазин');
  const [fridge, setFridge] = useState<FridgeItem[]>([]);
  const [aliases, setAliases] = useState<ProductAlias[]>([]);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [historyItems, setHistoryItems] = useState<ReceiptItem[]>([]);
  const [historyReceipt, setHistoryReceipt] = useState<Receipt | null>(null);
  const [progress, setProgress] = useState<RecognitionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [source, setSource] = useState<ReceiptSource>('text');
  const [pdfWithoutText, setPdfWithoutText] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [aliasEditing, setAliasEditing] = useState<ProductAlias | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Receipt | null>(null);
  const [selectedFile, setSelectedFile] = useState<{ file: File; source: ReceiptSource; url: string | null } | null>(null);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      const key = 'receipt-draft-v2:' + data.user.id;
      setDraftKey(key);
      try { setRecoverable(localStorage.getItem(key)); } catch { /* Storage can be unavailable. */ }
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!parsed || !draftKey) return;
    const safeParsed = { ...parsed, rawText: '', fiscalFn: null, fiscalFd: null, fiscalFp: null };
    try { localStorage.setItem(draftKey, JSON.stringify({ version: 2, parsed: safeParsed, items, store, source, draftId, operationId })); }
    catch { setImportError('Не удалось сохранить черновик на устройстве. Не закрывайте страницу.'); }
  }, [parsed, items, store, source, draftId, operationId, draftKey]);
  useEffect(() => {
    if (!parsed || !draftKey || draftId || !receiptKey(parsed) || storageError) return;
    let cancelled = false;
    // Fiscal fields stay in the owner-protected server draft, never browser storage.
    void api.createReceiptDraft({ operationId, store, source, purchasedAt: parsed.purchasedAt,
      totalAmount: parsed.totalAmount, fiscalFn: parsed.fiscalFn, fiscalFd: parsed.fiscalFd,
      fiscalFp: parsed.fiscalFp, receiptKey: receiptKey(parsed), items })
      .then(receipt => { if (!cancelled) setDraftId(receipt.id); })
      .catch(() => { /* Offline: edited items remain in the local draft; retry on import. */ });
    return () => { cancelled = true; };
  }, [parsed, draftKey, draftId, operationId, store, source, storageError]);

  const reloadHistory = async () => setHistory(await api.fetchReceipts());

  useEffect(() => {
    void api.fetchFridge()
      .then(setFridge)
      .catch((caught) => setError(errorMessage(caught)));
    void Promise.all([api.fetchProductAliases(), api.fetchReceipts()])
      .then(([nextAliases, nextHistory]) => {
        setAliases(nextAliases);
        setHistory(nextHistory);
        setStorageError(null);
      })
      .catch((caught) => setStorageError(errorMessage(caught)));
  }, []);

  useEffect(() => () => { recognitionAbort.current?.abort(); }, []);

  useEffect(() => () => {
    if (selectedFile?.url) URL.revokeObjectURL(selectedFile.url);
  }, [selectedFile]);

  const selectFile = (file: File, nextSource: ReceiptSource) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLocaleLowerCase().endsWith('.pdf');
    const isImage = /^image\/(jpeg|png|webp)$/.test(file.type);
    if (!isPdf && !isImage) {
      setError('Поддерживаются JPEG, PNG, WebP и PDF.');
      return;
    }
    setSelectedFile({ file, source: nextSource, url: isImage && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null });
    setError(null);
  };

  const applyParsed = (text: string, nextSource: ReceiptSource) => {
    const result = parseReceipt(text);
    setRawText(text);
    setParsed(result);
    setStore(result.store);
    setItems(result.items.map((item) => ({ ...matchReceiptItem(item, aliases, fridge, result.store),
      expiryEstimated: true, expiresAt: defaultExpiresAt(normalizeReceiptProduct(item.rawName) ?? '', result.purchasedAt ? new Date(result.purchasedAt) : new Date()) })));
    setOperationId(crypto.randomUUID()); setReviewedTotals(false); setCompleted(false);
    setSource(nextSource);
    setDraftId(null);
    setError(null);
    setImportError(null);
    setSelectedFile(null);
  };

  const handleFile = async (file: File, nextSource: ReceiptSource) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLocaleLowerCase().endsWith('.pdf');
    const isImage = /^image\/(jpeg|png|webp)$/.test(file.type);
    if (!isPdf && !isImage) {
      setError('Поддерживаются JPEG, PNG, WebP и PDF.');
      return;
    }
    const controller = new AbortController(); recognitionAbort.current = controller;
    setBusy(true);
    setError(null);
    setProgress({ stage: 'Подготовка', progress: 0 });
    setPdfWithoutText(null);
    try {
      if (isPdf) {
        const result = await extractPdfText(file, setProgress, controller.signal);
        if (!result.hasTextLayer) {
          setPdfWithoutText(file);
          setError(`В PDF (${result.pages} стр.) нет текстового слоя. Запустите OCR страниц.`);
          return;
        }
        if (!controller.signal.aborted) applyParsed(result.text, 'pdf');
      } else {
        const text = await recognizeImage(file, setProgress, controller.signal);
        if (!text) throw new Error('Распознавание не нашло текст. Попробуйте более чёткое фото.');
        if (!controller.signal.aborted) applyParsed(text, nextSource);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handlePdfOcr = async () => {
    if (!pdfWithoutText) return;
    const controller = new AbortController(); recognitionAbort.current = controller;
    setBusy(true);
    setError(null);
    setProgress({ stage: 'Загружаем OCR', progress: 0 });
    try {
      const text = await recognizePdfPages(pdfWithoutText, setProgress, controller.signal);
      if (!text) throw new Error('На страницах PDF не удалось распознать текст.');
      if (!controller.signal.aborted) applyParsed(text, 'pdf');
      setPdfWithoutText(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const updateItem = (index: number, patch: Partial<ReceiptItem>) => {
    setItems((current) => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      const next = { ...item, ...patch };
      if (patch.packageAmount !== undefined || patch.packageUnit !== undefined || patch.receiptQuantity !== undefined) {
        next.fridgeAmount = next.packageAmount && next.receiptQuantity ? next.packageAmount * next.receiptQuantity : null;
        next.fridgeUnit = next.packageUnit ?? null;
      }
      if (patch.normalizedName !== undefined || patch.fridgeAmount !== undefined || patch.fridgeUnit !== undefined || patch.packageAmount !== undefined || patch.receiptQuantity !== undefined) {
        next.matchStatus = 'manual';
        next.needsReview = !next.normalizedName.trim() || !next.fridgeAmount || !next.fridgeUnit;
      }
      if (patch.normalizedName !== undefined || patch.fridgeUnit !== undefined) {
        next.matchedFridgeIds = [];
      }
      return next;
    }));
  };

  const receiptPlan = useMemo(() => planReceiptImport(items, fridge), [items, fridge]);
  const canImport = receiptPlan.errors.length === 0 && items.some((item) => item.includeInFridge)
    && items.filter((item) => item.includeInFridge).every((item) =>
      item.normalizedName.trim() && item.fridgeAmount !== null && Number.isFinite(item.fridgeAmount) && item.fridgeAmount > 0 && item.fridgeUnit !== null && (!item.needsReview || item.confirmed) && (item.totalPrice === null || (Number.isFinite(item.totalPrice) && item.totalPrice >= 0 && Math.abs(item.totalPrice * 100 - Math.round(item.totalPrice * 100)) < 0.000001))
    );
  const invalidSelectedCount = items.filter((item) =>
    item.includeInFridge
    && (!item.normalizedName.trim() || item.fridgeAmount === null || item.fridgeAmount <= 0 || item.fridgeUnit === null)
  ).length;

  const possibleDuplicate = useMemo(() => {
    if (!parsed || receiptKey(parsed) || parsed.totalAmount === null || !parsed.purchasedAt) return null;
    const date = parsed.purchasedAt.slice(0, 10);
    return history.find((receipt) =>
      receipt.store === store
      && receipt.totalAmount === parsed.totalAmount
      && (receipt.purchasedAt ?? receipt.createdAt).slice(0, 10) === date
    ) ?? null;
  }, [history, parsed, store]);

  const lineSum = items.reduce((sum, item) => sum + Math.round((item.totalPrice ?? 0) * 100), 0) / 100;
  const includedCost = items.filter(item => item.includeInFridge && item.action !== 'keep').reduce((sum, item) => sum + Math.round((item.totalPrice ?? 0) * 100), 0) / 100;
  const totalsNeedReview = parsed && (parsed.totalAmount === null || items.some(item => item.totalPrice === null) || Math.abs(lineSum - parsed.totalAmount) > 0.02);
  const handleImport = async (conflictMode: ReceiptConflictMode = 'sum') => {
    if (!parsed || !canImport || importLock.current) return;
    importLock.current = true;
    setBusy(true);
    setImportError(null);
    try {
      let receiptId = draftId;
      if (!receiptId) {
        const draft = await api.createReceiptDraft({
          operationId,
          store,
          source,
          purchasedAt: parsed.purchasedAt,
          totalAmount: parsed.totalAmount,
          fiscalFn: parsed.fiscalFn,
          fiscalFd: parsed.fiscalFd,
          fiscalFp: parsed.fiscalFp,
          receiptKey: receiptKey(parsed),
          items
        });
        receiptId = draft.id;
        setDraftId(draft.id);
      }
      await api.updateReceiptMetadata(receiptId, { store, purchasedAt: parsed.purchasedAt, totalAmount: parsed.totalAmount });
      await api.importReceipt(receiptId, items, store, conflictMode, reviewedTotals);
      toast.show(`Чек импортирован: ${items.filter((item) => item.includeInFridge).length} позиций.`, 'success');
      try { if (draftKey) localStorage.removeItem(draftKey); } catch { /* Import has already committed. */ }
      setRecoverable(null); setCompleted(true);
      setParsed(null);
      setItems([]);
      setRawText('');
      setDraftId(null);

      const [fridgeResult, historyResult] = await Promise.allSettled([api.fetchFridge(), api.fetchReceipts()]);
      if (fridgeResult.status === 'fulfilled') setFridge(fridgeResult.value);
      if (historyResult.status === 'fulfilled') setHistory(historyResult.value);
      if (fridgeResult.status === 'rejected' || historyResult.status === 'rejected') {
        toast.show('Продукты добавлены, но список не обновился. Перезагрузите страницу.', 'info');
      }
    } catch (caught) {
      const message = errorMessage(caught);
      setImportError(message);
      toast.show(message, 'error');
      await reloadHistory().catch(() => undefined);
    } finally {
      importLock.current = false;
      setBusy(false);
    }
  };

  const openHistory = async (receipt: Receipt) => {
    setHistoryReceipt(receipt);
    setHistoryItems([]);
    try {
      setHistoryItems(await api.fetchReceiptItems(receipt.id));
    } catch (caught) {
      toast.show(errorMessage(caught), 'error');
    }
  };

  const deleteHistoryReceipt = async (receipt: Receipt) => {
    setBusy(true);
    try {
      await api.deleteReceipt(receipt.id);
      setHistory((current) => current.filter((item) => item.id !== receipt.id));
      if (historyReceipt?.id === receipt.id) setHistoryReceipt(null);
      toast.show('Чек удалён из истории. Продукты остались в холодильнике.', 'info');
    } catch (caught) {
      toast.show(errorMessage(caught), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl text-ink">Сканировать чек</h1>
        <p className="mt-1 text-sm text-ink-soft">Фото остаётся на устройстве; в базу сохраняются только распознанные данные.</p>
      </div>

      {completed && <Card><p>Продукты добавлены.</p><a className="underline" href="#/fridge">Перейти в холодильник</a></Card>}
      {recoverable && !parsed && <Card><p>Есть незавершённый импорт.</p><Button onClick={() => {
        try { const saved = JSON.parse(recoverable); if (saved.version !== 2 || !Array.isArray(saved.items)) throw new Error();
          setParsed(saved.parsed); setItems(saved.items); setStore(saved.store); setSource(saved.source); setDraftId(saved.draftId); setOperationId(saved.operationId); setRecoverable(null);
        } catch { setError('Черновик повреждён. Начните новый импорт.'); }
      }}>Продолжить импорт</Button><Button variant="ghost" onClick={() => { if (draftKey) localStorage.removeItem(draftKey); setRecoverable(null); }}>Удалить черновик</Button></Card>}
      <Card className="space-y-4"><details open={!parsed}><summary className="cursor-pointer pb-3 font-semibold">1. Загрузка чека</summary>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button disabled={busy} onClick={() => cameraRef.current?.click()}>
            <Camera className="size-4" aria-hidden="true" /> Сделать фото
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => uploadRef.current?.click()}>
            <Upload className="size-4" aria-hidden="true" /> Выбрать изображение
          </Button>
          <input ref={cameraRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
            onChange={(event) => event.target.files?.[0] && selectFile(event.target.files[0], 'camera')} />
          <input ref={uploadRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
            onChange={(event) => event.target.files?.[0] && selectFile(event.target.files[0], 'upload')} />
        </div>

        {selectedFile ? (
          <div className="rounded-2xl border border-cream-300 bg-cream-50 p-3">
            {selectedFile.url ? <img src={selectedFile.url} alt="Предпросмотр чека" className="mx-auto max-h-[420px] w-auto max-w-full rounded-xl border border-cream-300 object-contain" /> : <div className="grid min-h-32 place-items-center rounded-xl bg-white text-center text-sm text-ink-soft"><FileText className="mb-2 size-8" /><span>{selectedFile.file.name}</span></div>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void handleFile(selectedFile.file, selectedFile.source)}><ScanLine className="size-4" />Распознать</Button>
              <Button variant="ghost" disabled={busy} onClick={() => selectedFile.source === 'camera' ? cameraRef.current?.click() : uploadRef.current?.click()}>{selectedFile.source === 'camera' ? 'Переснять' : 'Выбрать другое изображение'}</Button>
              <Button variant="ghost" disabled={busy} onClick={() => setSelectedFile(null)}>Отмена</Button>
            </div>
          </div>
        ) : null}

        {progress && (
          <div role="status" className="space-y-1">
            <div className="flex justify-between text-xs text-ink-soft"><span>{progress.stage}</span><span>{Math.round(progress.progress * 100)}%</span></div>
<Button variant="ghost" onClick={() => { recognitionAbort.current?.abort(); setError('Распознавание отменено. Можно повторить попытку.'); }}>Отменить распознавание</Button>
            <div className="h-2 overflow-hidden rounded-full bg-cream-300"><div className="h-full bg-terra-500 transition-all" style={{ width: `${Math.round(progress.progress * 100)}%` }} /></div>
          </div>
        )}
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {pdfWithoutText && <Button disabled={busy} onClick={() => void handlePdfOcr()}><ScanLine className="size-4" /> Распознать страницы PDF</Button>}

        <Field label="…или вставьте текст электронного чека" htmlFor="receipt-text">
          <Textarea id="receipt-text" rows={7} value={rawText} onChange={(event) => setRawText(event.target.value)} placeholder="Вставьте строки чека сюда" />
        </Field>
        <Button variant="ghost" disabled={busy || !rawText.trim()} onClick={() => applyParsed(rawText, 'text')}>
          <FileText className="size-4" /> Разобрать текст
        </Button>
      </details></Card>

      {parsed && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-display text-xl">2. Проверьте позиции</h2><p className="text-sm text-ink-soft">Ничего не добавится без подтверждения.</p></div>
            <Badge tone={items.some((item) => item.includeInFridge && item.needsReview) ? 'warn' : 'ok'}>{items.filter((item) => item.includeInFridge && item.needsReview).length} требуют проверки</Badge>
          </div>
          <p className="text-sm">Найдено: {items.length} · Исключено: {items.filter(item => !item.includeInFridge).length} · Итого: {money(parsed.totalAmount)}</p>
          <Field label="Общая сумма чека, ₽" htmlFor="receipt-total"><Input id="receipt-total" type="number" min="0" step="0.01" value={parsed.totalAmount ?? ''} onChange={e => { setParsed({ ...parsed, totalAmount: e.target.value ? Number(e.target.value) : null }); setReviewedTotals(false); }} /></Field>
          <Field label="Дата покупки" htmlFor="purchase-date"><Input id="purchase-date" type="datetime-local" value={parsed.purchasedAt?.slice(0,16) ?? ''} onChange={e => { const purchasedAt = e.target.value || null; setParsed({ ...parsed, purchasedAt }); setItems(current => current.map(item => item.expiryEstimated ? { ...item, expiresAt: defaultExpiresAt(item.normalizedName, purchasedAt ? new Date(purchasedAt) : new Date()) } : item)); }} /></Field>
          <Field label="Магазин" htmlFor="receipt-store"><Select id="receipt-store" value={store} onChange={(event) => setStore(event.target.value as ReceiptStore)}>{STORES.map((name) => <option key={name}>{name}</option>)}</Select></Field>
          {parsed.warnings.map((warning) => <p key={warning} className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{warning}</p>)}
          {possibleDuplicate && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">В истории есть чек этого магазина с той же датой и суммой. Это только предупреждение — импорт не заблокирован.</p>}

          <div className="space-y-3">
            <datalist id="receipt-products">{fridge.map(product => <option key={product.id} value={product.name} />)}</datalist>
            {(['review', 'ready', 'excluded'] as const).map(group => <details key={group} open={group !== 'excluded'}><summary className="cursor-pointer py-3 font-semibold">{group === 'review' ? 'Требуют проверки' : group === 'ready' ? 'Готовы к добавлению' : 'Исключённые'}</summary>
            {items.map((item, index) => ({ item, index })).filter(({ item }) => group === 'excluded' ? !item.includeInFridge : item.includeInFridge && (group === 'review' ? item.needsReview : !item.needsReview)).map(({ item, index }) => (
              <article key={`${item.lineNumber}-${index}`} className="rounded-2xl border border-cream-300 bg-white p-3">
                <label className="flex items-start gap-3">
                  <input className="mt-1 size-5 accent-terra-500" type="checkbox" checked={item.includeInFridge} onChange={(event) => updateItem(index, { includeInFridge: event.target.checked })} />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{item.normalizedName} · {item.fridgeAmount ?? '—'} {item.fridgeUnit}</span><span className="block break-words text-xs text-ink-muted">{item.rawName}</span><span className="mt-1 block text-xs text-ink-soft">Цена: {money(item.totalPrice)}{item.discountAmount != null ? ' · Скидка: ' + money(item.discountAmount) : ''}</span></span>
                </label>
                <details open={item.needsReview}><summary className="cursor-pointer py-2 text-sm text-ink-soft">Изменить позицию</summary><div className="mt-3 grid gap-3 sm:grid-cols-[1fr_8rem_6rem_8rem]">
                  <Field label="Продукт" htmlFor={`item-name-${index}`}><Input id={`item-name-${index}`} list="receipt-products" value={item.normalizedName} disabled={!item.includeInFridge} onChange={(event) => updateItem(index, { normalizedName: event.target.value })} /></Field>
                  <Field label="Количество" htmlFor={`item-amount-${index}`}><Input id={`item-amount-${index}`} type="number" min="0.001" step="any" value={item.fridgeAmount ?? ''} disabled={!item.includeInFridge} onChange={(event) => updateItem(index, { fridgeAmount: event.target.value ? Number(event.target.value) : null })} /></Field>
                  <Field label="Единица" htmlFor={`item-unit-${index}`}><Select id={`item-unit-${index}`} value={item.fridgeUnit ?? ''} disabled={!item.includeInFridge} onChange={(event) => updateItem(index, { fridgeUnit: event.target.value as Unit })}><option value="" disabled>—</option><option>г</option><option>мл</option><option>шт</option></Select></Field>
                  <Field label="Цена, ₽" htmlFor={`item-price-${index}`}><Input id={`item-price-${index}`} type="number" min="0" step="0.01" value={item.totalPrice ?? ''} disabled={!item.includeInFridge} onChange={(event) => updateItem(index, { totalPrice: event.target.value ? Number(event.target.value) : null })} /></Field>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Действие" htmlFor={'action-'+index}><Select id={'action-'+index} value={item.action ?? 'sum'} onChange={e => updateItem(index, { action: e.target.value as ReceiptItem['action'] })}><option value="sum">Прибавить покупку</option><option value="create">Создать новый продукт</option><option value="replace">Заменить остаток</option><option value="keep">Оставить остаток</option></Select></Field>
                  <Field label="Годен до (типовой срок приблизительный)" htmlFor={'expiry-'+index}><Input id={'expiry-'+index} type="date" value={item.expiresAt ?? ''} onChange={e => updateItem(index, { expiresAt: e.target.value || null, expiryEstimated: false })} /></Field>
                  <Field label="Упаковок" htmlFor={'packs-'+index}><Input id={'packs-'+index} type="number" min="0.001" step="any" value={item.receiptQuantity ?? ''} onChange={e => updateItem(index, { receiptQuantity: e.target.value ? Number(e.target.value) : null })} /></Field>
                  <Field label="Размер упаковки в базовых единицах" htmlFor={'pack-'+index}><Input id={'pack-'+index} type="number" min="0.001" step="any" value={item.packageAmount ?? ''} onChange={e => updateItem(index, { packageAmount: e.target.value ? Number(e.target.value) : null, packageUnit: item.fridgeUnit })} /></Field>
                </div></details>
                <p className="mt-2 text-xs">Было: {fridge.filter(f => f.name.toLocaleLowerCase() === item.normalizedName.toLocaleLowerCase() && f.unit === item.fridgeUnit).reduce((sum, f) => sum + f.amount, 0)} · Куплено: {item.fridgeAmount ?? '—'} {item.fridgeUnit}</p>
                {item.matchStatus === 'unmatched' && <div className="flex flex-wrap gap-2">{suggestReceiptProducts(item.normalizedName, fridge).map(product => <Button variant="ghost" key={product.id} onClick={() => updateItem(index, { normalizedName: product.name, fridgeUnit: product.unit })}>{product.name} ({product.unit})</Button>)}</div>}
                {item.includeInFridge && receiptReviewReasons(item).map(reason => <p key={reason} className="mt-2 text-xs font-semibold text-amber-800">{reason}</p>)}
                {item.needsReview && item.includeInFridge && <Button variant="ghost" onClick={() => updateItem(index, { confirmed: true, needsReview: false, matchStatus: 'manual' })}>Название и количество проверены</Button>}
              </article>
            ))}</details>)}
          </div>

          <div className="rounded-2xl bg-cream-100 p-4 text-sm">
            <h3 className="font-display text-xl">3. Подтверждение</h3><p className="font-semibold text-ink">Будет обработано: {items.filter((item) => item.includeInFridge).length}</p>
            <p className="mt-1 text-ink-soft">Новых: {receiptPlan.rows.filter(row => !row.exists && row.action !== 'keep').length}; пополнений: {receiptPlan.rows.filter(row => row.exists && row.action === 'sum').length}; замен: {receiptPlan.rows.filter(row => row.exists && row.action === 'replace').length}; без изменений: {receiptPlan.rows.filter(row => row.action === 'keep').length}; исключено: {items.filter(item => !item.includeInFridge).length}. Действие выбирается в каждой позиции.</p>
          </div>
          {storageError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p>{storageError}</p>
              <p className="mt-2">Проверьте подключение и актуальность миграций Supabase.</p>
            </div>
          )}
          {!storageError && invalidSelectedCount > 0 && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              Нельзя добавить: у {invalidSelectedCount} выбранных позиций не заполнены название, количество или единица. Заполните поля либо снимите флажок у этих позиций.
            </p>
          )}
          {receiptPlan.errors.map(message => <p key={message} role="alert" className="text-sm text-red-800">{message}</p>)}
          <div className="space-y-2">{receiptPlan.rows.map(row => <p className="rounded-xl bg-cream-100 p-3 text-sm" key={row.name + row.unit}>{row.name}: {row.before} + {row.purchased} куплено → <strong>{row.after} {row.unit}</strong> · {row.action === 'replace' ? 'Замена' : row.action === 'keep' ? 'Без изменений' : 'Добавление'}</p>)}</div>
          {importError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{importError}</div>}
          <p className="text-sm">Сумма строк: {money(lineSum)} · Добавляемые продукты: {money(includedCost)} · Исключённые товары: {money(items.filter(item => !item.includeInFridge).reduce((sum,item) => sum + (item.totalPrice ?? 0),0))}</p>
          {totalsNeedReview && <label className="flex gap-3 rounded-xl bg-amber-50 p-3 text-sm"><input type="checkbox" checked={reviewedTotals} onChange={e => setReviewedTotals(e.target.checked)} />Я проверил сумму и неполные данные. Расхождение: {parsed.totalAmount === null ? 'итог неизвестен' : money(lineSum - parsed.totalAmount)}</label>}
          <Button className="sticky bottom-2 z-10 w-full mb-[env(safe-area-inset-bottom)]" disabled={busy || !canImport || storageError !== null || (!!totalsNeedReview && !reviewedTotals)} onClick={() => void handleImport('sum')}>{busy ? 'Сохраняем…' : 'Добавить выбранное в холодильник'}</Button>
        </Card>
      )}

      <Card className="space-y-3">
        <div className="flex items-center gap-2"><History className="size-5 text-terra-500" /><h2 className="font-display text-xl">История чеков</h2></div>
        {!history.length && <p className="text-sm text-ink-soft">Сохранённых чеков пока нет.</p>}
        <ul className="divide-y divide-cream-300">
          {history.map((receipt) => (
            <li key={receipt.id} className="flex items-center gap-3 py-3">
              <button className="min-w-0 flex-1 text-left" onClick={() => void openHistory(receipt)}>
                <span className="block font-semibold text-ink">{receipt.store ?? 'Магазин не указан'}</span>
                <span className="block text-xs text-ink-soft">{new Date(receipt.purchasedAt ?? receipt.createdAt).toLocaleDateString('ru-RU')} · {money(receipt.totalAmount)} · {receipt.itemCount ?? 0} поз. · В холодильник: {money(receipt.importedCost ?? null)}{receipt.unknownCostCount ? ' + неизвестная часть' : ''}</span>
              </button>
              <Badge tone={receipt.status === 'imported' ? 'ok' : 'warn'}>{receipt.status === 'imported' ? 'Импортирован' : 'Черновик'}</Badge>
              <button disabled={busy || receipt.status === 'imported'} aria-label={`Удалить чек ${receipt.store ?? ''}`} className="rounded-full p-2 text-red-700 hover:bg-red-50 disabled:opacity-45" onClick={() => setDeleteTarget(receipt)}><Trash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      </Card>

      <Card><details><summary className="cursor-pointer py-2 font-semibold">Сохранённые соответствия ({aliases.length})</summary><div className="space-y-2">{aliases.map(alias => <div className="flex flex-wrap items-center gap-2 border-b border-cream-300 py-2" key={alias.id}><span className="min-w-0 flex-1 break-words text-sm">{alias.store ?? 'Все магазины'} · {alias.rawNameKey} → {alias.productName} · {alias.packageAmount ?? '—'} {alias.packageUnit}</span><Button variant="ghost" onClick={() => setAliasEditing(alias)}>Изменить</Button><Button variant="ghost" onClick={() => { void api.deleteProductAlias(alias.id).then(() => setAliases(current => current.filter(a => a.id !== alias.id))).catch(caught => toast.show(errorMessage(caught), 'error')); }}>Удалить</Button></div>)}</div></details></Card>
      <Modal open={aliasEditing !== null} title="Изменить соответствие" onClose={() => setAliasEditing(null)}>{aliasEditing && <div className="space-y-3"><Field label="Название продукта" htmlFor="alias-name"><Input id="alias-name" value={aliasEditing.productName} onChange={e => setAliasEditing({ ...aliasEditing, productName: e.target.value })} /></Field><Field label="Размер упаковки" htmlFor="alias-pack"><Input id="alias-pack" type="number" min="0.001" step="any" value={aliasEditing.packageAmount ?? ''} onChange={e => setAliasEditing({ ...aliasEditing, packageAmount: e.target.value ? Number(e.target.value) : null })} /></Field><Field label="Единица упаковки" htmlFor="alias-unit"><Select id="alias-unit" value={aliasEditing.packageUnit ?? ''} onChange={e => setAliasEditing({ ...aliasEditing, packageUnit: e.target.value ? e.target.value as Unit : null })}><option value="">Не определена</option><option>г</option><option>мл</option><option>шт</option></Select></Field><Button disabled={!aliasEditing.productName.trim() || (!!aliasEditing.packageAmount && !aliasEditing.packageUnit)} onClick={() => { void api.updateProductAlias(aliasEditing).then(() => { setAliases(current => current.map(a => a.id === aliasEditing.id ? aliasEditing : a)); setAliasEditing(null); }).catch(caught => toast.show(errorMessage(caught), 'error')); }}>Сохранить соответствие</Button></div>}</Modal>
      <Modal open={historyReceipt !== null} title={historyReceipt?.store ?? 'Чек'} onClose={() => setHistoryReceipt(null)}>
        <div className="space-y-3">
          {historyItems.map((item) => <div key={item.id ?? item.lineNumber} className="rounded-xl border border-cream-300 p-3"><p className="text-xs text-ink-muted">{item.rawName}</p><p className="font-semibold">{item.normalizedName}</p><p className="text-sm text-ink-soft">{item.fridgeAmount ?? '—'} {item.fridgeUnit ?? ''} · {money(item.totalPrice)} · {item.includeInFridge ? item.action ?? 'sum' : 'Исключено'} · {item.expiresAt ?? 'Срок не указан'}</p></div>)}
          {!historyItems.length && <p className="text-sm text-ink-soft">Позиции не найдены.</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Удалить чек из истории?"
        description="Чек и его позиции будут удалены без возможности восстановления. Уже добавленные продукты останутся в холодильнике."
        busy={busy}
        actions={[
          { label: 'Удалить чек', value: 'delete', variant: 'danger' },
          { label: 'Отмена', value: 'cancel', variant: 'ghost' }
        ]}
        onResolve={(value) => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (value === 'delete' && target) void deleteHistoryReceipt(target);
        }}
      />
    </div>
  );
}
