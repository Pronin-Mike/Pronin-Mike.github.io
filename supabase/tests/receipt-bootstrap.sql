-- Isolated PostgreSQL harness only. Never run on a hosted database.
do $$begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; create role authenticated; create role service_role; end if; end$$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
create table public.fridge_items(id uuid primary key default gen_random_uuid(), name text not null, amount numeric not null check(amount>=0),unit text not null check(unit in ('г','мл','шт')),expires_at date,updated_at timestamptz default now(),last_purchase_price numeric);
create table public.dishes(id uuid primary key default gen_random_uuid());
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store text,
  source text not null check (source in ('camera', 'upload', 'pdf', 'text')),
  purchased_at timestamptz,
  total_amount numeric check (total_amount is null or total_amount >= 0),
  fiscal_fn text,
  fiscal_fd text,
  fiscal_fp text,
  receipt_key text,
  status text not null default 'draft' check (status in ('draft', 'imported')),
  imported_at timestamptz,
  created_at timestamptz not null default now()
);

-- CREATE TABLE IF NOT EXISTS не обновляет ограничения ранее созданной таблицы.
-- Пересоздаём контракт явно; NOT VALID сохраняет совместимость со старыми строками,
-- но все новые записи уже проверяются по актуальным значениям приложения.
alter table public.receipts drop constraint if exists receipts_source_check;
alter table public.receipts
  add constraint receipts_source_check
  check (source in ('camera', 'upload', 'pdf', 'text')) not valid;

alter table public.receipts drop constraint if exists receipts_status_check;
alter table public.receipts
  add constraint receipts_status_check
  check (status in ('draft', 'imported')) not valid;

-- В приложении магазин хранится как отображаемое русское название. Старые
-- версии схемы ожидали технические slug-значения и блокировали создание чека.
alter table public.receipts drop constraint if exists receipts_store_check;
alter table public.receipts
  add constraint receipts_store_check
  check (
    store is null or store in (
      'Пятёрочка', 'В1', 'Перекрёсток', 'ДА!', 'Другой магазин',
      'pyaterochka', 'v1', 'perekrestok', 'da', 'other'
    )
  ) not valid;

create unique index if not exists receipts_user_key_unique
  on public.receipts(user_id, receipt_key)
  where receipt_key is not null;

-- Имя из ранней версии схемы описывало тот же индекс.
drop index if exists public.idx_receipts_user_key;

create table if not exists public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  line_number integer not null,
  raw_name text not null,
  normalized_name text not null,
  receipt_quantity numeric,
  receipt_unit text,
  fridge_amount numeric,
  fridge_unit text check (fridge_unit is null or fridge_unit in ('г', 'мл', 'шт')),
  unit_price numeric,
  total_price numeric,
  include_in_fridge boolean not null default true,
  match_status text not null,
  created_at timestamptz not null default now()
);

alter table public.receipt_items drop constraint if exists receipt_items_fridge_unit_check;
alter table public.receipt_items
  add constraint receipt_items_fridge_unit_check
  check (fridge_unit is null or fridge_unit in ('г', 'мл', 'шт')) not valid;

alter table public.receipt_items drop constraint if exists receipt_items_match_status_check;
alter table public.receipt_items
  add constraint receipt_items_match_status_check
  check (match_status in (
    'unmatched', 'alias', 'fridge', 'normalized', 'manual',
    'suggested', 'confirmed'
  )) not valid;

create table if not exists public.product_aliases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store text,
  raw_name_key text not null,
  product_name text not null,
  package_amount numeric,
  package_unit text check (package_unit is null or package_unit in ('г', 'мл', 'шт')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.product_aliases drop constraint if exists product_aliases_package_unit_check;
alter table public.product_aliases
  add constraint product_aliases_package_unit_check
  check (package_unit is null or package_unit in ('г', 'мл', 'шт')) not valid;

alter table public.product_aliases drop constraint if exists product_aliases_store_check;
alter table public.product_aliases
  add constraint product_aliases_store_check
  check (
    store is null or store in (
      'Пятёрочка', 'В1', 'Перекрёсток', 'ДА!', 'Другой магазин',
      'pyaterochka', 'v1', 'perekrestok', 'da', 'other'
    )
  ) not valid;

create unique index if not exists product_aliases_user_store_name_unique
  on public.product_aliases(user_id, coalesce(store, ''), raw_name_key);


alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
alter table public.product_aliases enable row level security;
create policy product_aliases_own on public.product_aliases for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on public.receipts,public.receipt_items,public.product_aliases to authenticated;
-- Средневзвешенная стоимость остатков и неизменяемый журнал движений.
-- Целевой проект на момент подготовки: eehlbxdhwngmbqzghjyw.
-- Существующий last_purchase_price сохраняется только как справочное поле:
-- его нельзя безопасно использовать для восстановления стоимости остатков.

create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

alter table public.fridge_items
  add column if not exists total_cost numeric(14,4) not null default 0,
  add column if not exists priced_amount numeric not null default 0;

alter table public.fridge_items drop constraint if exists fridge_items_total_cost_check;
alter table public.fridge_items drop constraint if exists fridge_items_priced_amount_check;
alter table public.fridge_items drop constraint if exists fridge_items_cost_consistency_check;
alter table public.fridge_items
  add constraint fridge_items_total_cost_check check (total_cost >= 0),
  add constraint fridge_items_priced_amount_check check (priced_amount >= 0 and priced_amount <= amount),
  add constraint fridge_items_cost_consistency_check check (priced_amount > 0 or total_cost = 0);

create table if not exists public.product_movements (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null,
  fridge_item_id uuid references public.fridge_items(id) on delete set null,
  product_name text not null,
  unit text not null check (unit in ('г', 'мл', 'шт')),
  movement_type text not null check (movement_type in ('purchase', 'cook', 'waste', 'adjustment')),
  source text not null check (source in ('manual', 'receipt', 'csv', 'json', 'cook', 'waste', 'system')),
  amount_delta numeric not null,
  cost_delta numeric(14,4) not null,
  priced_amount_delta numeric not null,
  amount_after numeric not null check (amount_after >= 0),
  total_cost_after numeric(14,4) not null check (total_cost_after >= 0),
  priced_amount_after numeric not null check (priced_amount_after >= 0 and priced_amount_after <= amount_after),
  receipt_id uuid references public.receipts(id) on delete set null,
  dish_id uuid references public.dishes(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (priced_amount_after > 0 or total_cost_after = 0)
);

create index if not exists product_movements_operation_idx on public.product_movements(operation_id);
create index if not exists product_movements_item_created_idx on public.product_movements(fridge_item_id, created_at desc);
create index if not exists product_movements_type_created_idx on public.product_movements(movement_type, created_at desc);
create index if not exists product_movements_receipt_idx on public.product_movements(receipt_id) where receipt_id is not null;
create index if not exists product_movements_dish_idx on public.product_movements(dish_id) where dish_id is not null;

alter table public.product_movements enable row level security;
drop policy if exists product_movements_read_authenticated on public.product_movements;
create policy product_movements_read_authenticated
  on public.product_movements for select to authenticated using (true);

revoke all on table public.product_movements from public, anon, authenticated;
grant select on table public.product_movements to authenticated;

create or replace function app_private.write_product_movement(
  p_operation_id uuid,
  p_fridge_item_id uuid,
  p_product_name text,
  p_unit text,
  p_movement_type text,
  p_source text,
  p_amount_delta numeric,
  p_cost_delta numeric,
  p_priced_amount_delta numeric,
  p_amount_after numeric,
  p_total_cost_after numeric,
  p_priced_amount_after numeric,
  p_receipt_id uuid default null,
  p_dish_id uuid default null
) returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private, pg_temp
as $$
  insert into public.product_movements(
    operation_id, fridge_item_id, product_name, unit, movement_type, source,
    amount_delta, cost_delta, priced_amount_delta,
    amount_after, total_cost_after, priced_amount_after,
    receipt_id, dish_id, created_by
  ) values (
    p_operation_id, p_fridge_item_id, p_product_name, p_unit, p_movement_type, p_source,
    p_amount_delta, round(p_cost_delta, 4), p_priced_amount_delta,
    p_amount_after, round(p_total_cost_after, 4), p_priced_amount_after,
    p_receipt_id, p_dish_id, auth.uid()
  );
$$;
revoke all on function app_private.write_product_movement(uuid,uuid,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,uuid,uuid) from public, anon, authenticated;


