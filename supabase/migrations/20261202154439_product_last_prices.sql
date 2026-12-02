-- Shared cookbook: remember the last known purchase price independently of stock.
create table public.product_last_prices (
  name_key text not null,
  unit text not null check (unit in ('г','мл','шт')),
  product_name text not null,
  unit_price numeric not null check (unit_price >= 0 and unit_price::text not in ('NaN','Infinity','-Infinity')),
  purchase_amount numeric not null check (purchase_amount > 0),
  purchase_cost numeric not null check (purchase_cost >= 0),
  source text not null check (source in ('purchase','stock')),
  updated_at timestamptz not null,
  primary key(name_key,unit)
);
alter table public.product_last_prices enable row level security;
-- Same shared-household visibility as fridge_items and product_movements.
create policy product_last_prices_read on public.product_last_prices for select to authenticated using (true);
revoke all on public.product_last_prices from public, anon, authenticated;
grant select on public.product_last_prices to authenticated;

-- Called inside the existing, authenticated inventory RPC transaction. No new public RPC.
create function app_private.remember_purchase_price() returns trigger
language plpgsql security invoker
set search_path = pg_catalog, public, app_private, pg_temp
as $$
begin
  if new.movement_type='purchase' and new.amount_delta > 0
    and new.priced_amount_delta=new.amount_delta and new.cost_delta >= 0 then
    insert into public.product_last_prices(name_key,unit,product_name,unit_price,purchase_amount,purchase_cost,source,updated_at)
    values(public.ingredient_name_key(new.product_name),new.unit,new.product_name,
      new.cost_delta/new.amount_delta,new.amount_delta,new.cost_delta,'purchase',new.created_at)
    on conflict(name_key,unit) do update set
      product_name=excluded.product_name, unit_price=excluded.unit_price,
      purchase_amount=excluded.purchase_amount, purchase_cost=excluded.purchase_cost,
      source=excluded.source, updated_at=excluded.updated_at
    where excluded.updated_at >= product_last_prices.updated_at or product_last_prices.source='stock';
  end if;
  return new;
end;
$$;
revoke all on function app_private.remember_purchase_price() from public, anon, authenticated;
create trigger remember_purchase_price after insert on public.product_movements
for each row execute function app_private.remember_purchase_price();

-- Recover actual known purchases, including products that are already depleted/deleted.
insert into public.product_last_prices(name_key,unit,product_name,unit_price,purchase_amount,purchase_cost,source,updated_at)
select distinct on (public.ingredient_name_key(product_name),unit)
  public.ingredient_name_key(product_name),unit,product_name,cost_delta/amount_delta,amount_delta,cost_delta,'purchase',created_at
from public.product_movements
where movement_type='purchase' and amount_delta>0 and priced_amount_delta=amount_delta and cost_delta>=0
order by public.ingredient_name_key(product_name),unit,created_at desc,id desc;

-- Legacy/imported stocks without purchase history provide an explicitly estimated starting price.
insert into public.product_last_prices(name_key,unit,product_name,unit_price,purchase_amount,purchase_cost,source,updated_at)
select distinct on (public.ingredient_name_key(name),unit)
  public.ingredient_name_key(name),unit,name,total_cost/priced_amount,priced_amount,total_cost,'stock',coalesce(updated_at,now())
from public.fridge_items where priced_amount>0
order by public.ingredient_name_key(name),unit,updated_at desc nulls last,id desc
on conflict(name_key,unit) do nothing;
notify pgrst,'reload schema';
