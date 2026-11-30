create table public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  name_key text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  unit text not null check (length(btrim(unit)) between 1 and 30),
  amount numeric(15,3) not null check (amount > 0 and amount < 'Infinity'::numeric),
  bought boolean not null default false,
  created_at timestamptz not null default now()
);
create index shopping_list_user_idx on public.shopping_list_items(user_id);
create unique index shopping_list_pending_unique on public.shopping_list_items(user_id, name_key, unit) where not bought;
alter table public.shopping_list_items enable row level security;
create policy shopping_list_owner on public.shopping_list_items for all to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.shopping_list_items from anon, authenticated;
grant select, insert, delete on public.shopping_list_items to authenticated;
grant update(bought) on public.shopping_list_items to authenticated;

create function public.add_shopping_ingredients(p_ingredients jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  ingredient jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_ingredients) is distinct from 'array' then
    raise exception 'Ingredients must be an array';
  end if;
  if jsonb_array_length(p_ingredients) > 500 then raise exception 'Too many ingredients'; end if;
  -- Serialize additions for one owner; the entire recipe is committed atomically.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  for ingredient in select value from jsonb_array_elements(p_ingredients) loop
    insert into public.shopping_list_items(user_id, name, unit, amount)
    values (auth.uid(), btrim(ingredient->>'name'), btrim(ingredient->>'unit'), (ingredient->>'amount')::numeric)
    on conflict (user_id, name_key, unit) where not bought
    do update set amount = shopping_list_items.amount + excluded.amount;
  end loop;
end;
$$;
revoke all on function public.add_shopping_ingredients(jsonb) from public, anon;
grant execute on function public.add_shopping_ingredients(jsonb) to authenticated;
