/* ============================================================================
 * types.ts — типы предметной области и типы схемы Supabase.
 *
 * Схема БД уже создана в Supabase и здесь только описывается:
 *   sections, fridge_items, dishes, dish_ingredients, cook_log,
 *   view dishes_full, функция cook_dish(uuid).
 * ========================================================================== */

/* -------------------------------------------------------------------------- *
 * Единицы измерения (CHECK unit in ('г','мл','шт'))
 * -------------------------------------------------------------------------- */

export const UNITS = ['г', 'мл', 'шт'] as const;

export type Unit = (typeof UNITS)[number];

export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value);
}

/* -------------------------------------------------------------------------- *
 * Доменные типы (то, с чем работают компоненты)
 * -------------------------------------------------------------------------- */

export interface Section {
  id: string;
  title: string;
  sortOrder: number;
}

export interface DishIngredient {
  id?: string;
  name: string;
  amount: number;
  unit: Unit;
  sortOrder: number;
}

export interface Dish {
  mealIds?: string[];
  dishTypes?: string[];
  createdAt?: string | null;
  imagePath?: string | null;
  id: string;
  title: string;
  sectionId: string;
  calories?: number | null;
  timeMin: number | null;
  steps: string[];
  notes: string;
  ingredients: DishIngredient[];
}

export interface ProductPrice {
  name: string;
  unit: Unit;
  unitPrice: number;
  source: 'purchase' | 'stock';
  updatedAt: string;
}

export type ProductPriceRow = {
  name_key: string;
  unit: string;
  product_name: string;
  unit_price: number;
  purchase_amount: number;
  purchase_cost: number;
  source: string;
  updated_at: string;
};

export interface FridgeItem {
  id: string;
  name: string;
  amount: number;
  unit: Unit;
  updatedAt: string | null;
  /** Дата «годен до» в формате YYYY-MM-DD; null — срок не отслеживается. */
  expiresAt: string | null;
  /** Общая цена позиции в последнем импортированном чеке. */
  lastPurchasePrice?: number | null;
  /** Известная стоимость текущего остатка. */
  totalCost?: number;
  /** Часть текущего количества, для которой цена известна (в тех же единицах). */
  pricedAmount?: number;
}

/** Данные формы блюда (создание и редактирование). */
export interface DishInput {
  mealIds?: string[];
  dishTypes?: string[];
  createdAt?: string | null;
  imagePath?: string | null;
  title: string;
  sectionId: string;
  calories?: number | null;
  timeMin: number | null;
  steps: string[];
  notes: string;
  ingredients: DishIngredient[];
}

export interface FridgeInput {
  name: string;
  amount: number;
  unit: Unit;
  /** Если не задано — api подставит срок по названию (см. lib/shelfLife.ts). */
  expiresAt?: string | null;
  /** Для ручного ввода необязательно; при импорте чека заполняется автоматически. */
  lastPurchasePrice?: number | null;
  /** Общая стоимость добавляемого количества; null означает «цена неизвестна». */
  purchaseCost?: number | null;
  /** Поля снимка для CSV/JSON и атомарного массового импорта. */
  totalCost?: number;
  pricedAmount?: number;
}

export type MovementType = 'purchase' | 'cook' | 'waste' | 'adjustment';
export type MovementSource = 'manual' | 'receipt' | 'csv' | 'json' | 'cook' | 'waste' | 'system';

export interface ProductMovement {
  id: string;
  operationId: string;
  fridgeItemId: string | null;
  productName: string;
  unit: Unit;
  movementType: MovementType;
  source: MovementSource;
  amountDelta: number;
  costDelta: number;
  pricedAmountDelta: number;
  receiptId: string | null;
  dishId: string | null;
  createdAt: string;
}

/* -------------------------------------------------------------------------- *
 * Кассовые чеки
 * -------------------------------------------------------------------------- */

export type ReceiptSource = 'camera' | 'upload' | 'pdf' | 'text';
export type ReceiptStatus = 'draft' | 'imported';
export type ReceiptMatchStatus = 'alias' | 'fridge' | 'normalized' | 'manual' | 'unmatched';
export type ReceiptConflictMode = 'replace' | 'keep' | 'sum';

export interface Receipt {
  id: string;
  store: string | null;
  source: ReceiptSource;
  purchasedAt: string | null;
  totalAmount: number | null;
  fiscalFn: string | null;
  fiscalFd: string | null;
  fiscalFp: string | null;
  receiptKey: string | null;
  status: ReceiptStatus;
  importedAt: string | null;
  createdAt: string;
  itemCount?: number;
  importedCost?: number;
  unknownCostCount?: number;
}

export interface ReceiptItem {
  discountAmount?: number | null;
  classification?: 'food' | 'nonfood' | 'unknown';
  expiryEstimated?: boolean;
  action?: ReceiptConflictMode | 'create';
  expiresAt?: string | null;
  packageAmount?: number | null;
  packageUnit?: Unit | null;
  confirmed?: boolean;
  id?: string;
  /** Существующие строки холодильника той же канонической категории; в историю чека не записывается. */
  matchedFridgeIds?: string[];
  lineNumber: number;
  rawName: string;
  normalizedName: string;
  receiptQuantity: number | null;
  receiptUnit: string | null;
  fridgeAmount: number | null;
  fridgeUnit: Unit | null;
  unitPrice: number | null;
  totalPrice: number | null;
  includeInFridge: boolean;
  matchStatus: ReceiptMatchStatus;
  needsReview: boolean;
}

export interface ProductAlias {
  id: string;
  store: string | null;
  rawNameKey: string;
  productName: string;
  packageAmount: number | null;
  packageUnit: Unit | null;
}

/* -------------------------------------------------------------------------- *
 * Доступность блюда
 * -------------------------------------------------------------------------- */

export interface MissingIngredient {
  name: string;
  need: number;
  have: number;
  unit: Unit;
  /** 'absent' — продукта нет, 'unit' — другая единица, 'short' — мало. */
  reason: 'absent' | 'unit' | 'short' | 'expired';
  /** Единица, которая есть в холодильнике (для reason === 'unit'). */
  actualUnit?: Unit;
}

export interface Availability {
  available: boolean;
  missing: MissingIngredient[];
  missingText: string;
  ready: number;
  total: number;
}

/* -------------------------------------------------------------------------- *
 * Ответы RPC
 * -------------------------------------------------------------------------- */

export interface CookResult {
  success: boolean;
  message?: string;
  missing: MissingIngredient[];
  cost?: number;
  costComplete?: boolean;
  /** Названия просроченных ингредиентов, которые всё же были списаны. */
  expiredWarning?: string[];
}

export interface ConsumeResult {
  operationId: string;
  amount: number;
  remainingAmount: number;
  cost: number;
  costComplete: boolean;
}

/* -------------------------------------------------------------------------- *
 * Строки таблиц (как они лежат в PostgreSQL)
 *
 * Важно: это `type`-алиасы, а не `interface`. Только объектные типы-алиасы
 * получают неявную индексную сигнатуру, без которой схема не проходит
 * проверку GenericSchema в @supabase/postgrest-js.
 * -------------------------------------------------------------------------- */

export type SectionRow = {
  id: string;
  title_ru: string;
  sort_order: number;
};

export type FridgeItemRow = {
  id: string;
  name: string;
  amount: number;
  unit: string;
  updated_at: string | null;
  expires_at: string | null;
  last_purchase_price: number | null;
  total_cost: number;
  priced_amount: number;
};

export type ProductMovementRow = {
  id: string;
  operation_id: string;
  fridge_item_id: string | null;
  product_name: string;
  unit: string;
  movement_type: string;
  source: string;
  amount_delta: number;
  cost_delta: number;
  priced_amount_delta: number;
  amount_after: number;
  total_cost_after: number;
  priced_amount_after: number;
  receipt_id: string | null;
  dish_id: string | null;
  created_by: string | null;
  created_at: string;
};

export type DishRow = {
  meal_ids?: string[];
  dish_types?: string[];
  image_path?: string | null;
  id: string;
  title: string;
  section_id: string;
  calories?: number | null;
  time_min: number | null;
  steps: string[];
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type DishIngredientRow = {
  id: string;
  dish_id: string;
  name: string;
  amount: number;
  unit: string;
  sort_order: number;
};

export type CookLogRow = {
  id: string;
  dish_id: string | null;
  cooked_at: string | null;
};

export type ReceiptRow = {
  import_request: unknown | null;
  import_result: unknown | null;
  id: string;
  user_id: string;
  store: string | null;
  source: string;
  purchased_at: string | null;
  total_amount: number | null;
  fiscal_fn: string | null;
  fiscal_fd: string | null;
  fiscal_fp: string | null;
  receipt_key: string | null;
  status: string;
  imported_at: string | null;
  created_at: string;
};

export type ReceiptItemRow = {
  action?: ReceiptConflictMode | 'create';
  expires_at?: string | null;
  package_amount?: number | null;
  package_unit?: string | null;
  id: string;
  receipt_id: string;
  line_number: number;
  raw_name: string;
  normalized_name: string;
  receipt_quantity: number | null;
  receipt_unit: string | null;
  fridge_amount: number | null;
  fridge_unit: string | null;
  unit_price: number | null;
  total_price: number | null;
  include_in_fridge: boolean;
  match_status: string;
  created_at: string;
};

export type ProductAliasRow = {
  id: string;
  user_id: string;
  store: string | null;
  raw_name_key: string;
  product_name: string;
  package_amount: number | null;
  package_unit: string | null;
  created_at: string;
  updated_at: string;
};

/** Строка view dishes_full: ингредиенты приходят jsonb-агрегатом. */
export type DishFullRow = {
  created_at?: string | null;
  meal_ids?: string[];
  dish_types?: string[];
  image_path?: string | null;
  id: string;
  title: string;
  section_id: string;
  calories?: number | null;
  time_min: number | null;
  steps: string[] | null;
  notes: string | null;
  ingredients: unknown;
};

/* -------------------------------------------------------------------------- *
 * Payload'ы вставки/обновления
 * -------------------------------------------------------------------------- */

export type FridgeItemInsert = {
  id?: string;
  name: string;
  amount: number;
  unit: string;
  updated_at?: string | null;
  expires_at?: string | null;
  last_purchase_price?: number | null;
  total_cost?: number;
  priced_amount?: number;
};

export type FridgeItemUpdate = {
  name?: string;
  amount?: number;
  unit?: string;
  updated_at?: string | null;
  expires_at?: string | null;
  last_purchase_price?: number | null;
  total_cost?: number;
  priced_amount?: number;
};

export type DishInsert = {
  meal_ids?: string[];
  dish_types?: string[];
  image_path?: string | null;
  id?: string;
  title: string;
  section_id: string;
  calories?: number | null;
  time_min?: number | null;
  steps?: string[];
  notes?: string | null;
};

export type DishUpdate = {
  meal_ids?: string[];
  dish_types?: string[];
  image_path?: string | null;
  title?: string;
  section_id?: string;
  calories?: number | null;
  time_min?: number | null;
  steps?: string[];
  notes?: string | null;
};

export type DishIngredientInsert = {
  id?: string;
  dish_id: string;
  name: string;
  amount: number;
  unit: string;
  sort_order?: number;
};

/* -------------------------------------------------------------------------- *
 * Файл бэкапа (экспорт/импорт JSON)
 * -------------------------------------------------------------------------- */

export type BackupFile = {
  app: 'home-cookbook';
  version: number;
  exportedAt: string;
  fridge_items: FridgeItemRow[];
  dishes: DishRow[];
  dish_ingredients: DishIngredientRow[];
};

/* -------------------------------------------------------------------------- *
 * Тип схемы для типизированного клиента Supabase
 * -------------------------------------------------------------------------- */

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

type ViewDefinition<Row> = {
  Row: Row;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      shopping_list_items: TableDefinition<
        { id: string; user_id: string; name: string; name_key: string; unit: string; amount: number; bought: boolean; created_at: string },
        { name: string; unit: string; amount: number; user_id?: string; bought?: boolean },
        { bought?: boolean }
      >;
      sections: TableDefinition<SectionRow, SectionRow, Partial<SectionRow>>;
      fridge_items: TableDefinition<FridgeItemRow, FridgeItemInsert, FridgeItemUpdate>;
      dishes: TableDefinition<DishRow, DishInsert, DishUpdate>;
      dish_ingredients: TableDefinition<DishIngredientRow, DishIngredientInsert, Partial<DishIngredientInsert>>;
      cook_log: TableDefinition<
        CookLogRow,
        { id?: string; dish_id?: string | null; cooked_at?: string | null },
        { dish_id?: string | null; cooked_at?: string | null }
      >;
      receipts: TableDefinition<ReceiptRow, Partial<ReceiptRow> & Pick<ReceiptRow, 'user_id' | 'source' | 'status'>, Partial<ReceiptRow>>;
      receipt_items: TableDefinition<ReceiptItemRow, Omit<ReceiptItemRow, 'id' | 'created_at'>, Partial<ReceiptItemRow>>;
      product_aliases: TableDefinition<ProductAliasRow, Omit<ProductAliasRow, 'id' | 'created_at' | 'updated_at'>, Partial<ProductAliasRow>>;
      product_last_prices: TableDefinition<ProductPriceRow, never, never>;
      product_movements: TableDefinition<ProductMovementRow, never, never>;
    };
    Views: {
      dishes_full: ViewDefinition<DishFullRow>;
    };
    Functions: {
      add_shopping_ingredients: { Args: { p_ingredients: unknown }; Returns: undefined };
      cook_dish: {
        Args: { p_dish_id: string; p_operation_id: string; p_usage?: unknown };
        Returns: unknown;
      };
      create_receipt_draft: { Args: { p_id: string; p_receipt: unknown }; Returns: unknown };
      import_receipt: {
        Args: { p_receipt_id: string; p_items: unknown; p_aliases: unknown; p_conflict_mode: ReceiptConflictMode };
        Returns: unknown;
      };
      normalize_fridge_names: {
        Args: { p_groups: unknown };
        Returns: unknown;
      };
      mutate_fridge_item: {
        Args: {
          p_item_id: string | null;
          p_name: string;
          p_amount: number;
          p_unit: string;
          p_expires_at: string | null;
          p_purchase_cost: number | null;
          p_mode: 'create' | 'sum' | 'replace' | 'adjust';
        };
        Returns: unknown;
      };
      delete_fridge_item: { Args: { p_item_id: string }; Returns: undefined };
      clear_fridge: { Args: Record<string, never>; Returns: number };
      waste_product: { Args: { p_item_id: string; p_amount: number }; Returns: unknown };
      consume_product: {
        Args: { p_item_id: string; p_amount: number; p_operation_id: string };
        Returns: unknown;
      };
      waste_expired_products: { Args: Record<string, never>; Returns: unknown };
      apply_fridge_import: { Args: { p_plan: unknown; p_source?: 'csv' | 'json' }; Returns: unknown };
      restore_backup: { Args: { p_fridge: unknown; p_dishes: unknown }; Returns: unknown };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
