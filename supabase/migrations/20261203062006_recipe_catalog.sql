-- Additive migration. Existing recipe content, IDs and cooking RPC are preserved.
insert into public.sections(id,title_ru,sort_order) values ('snack','Перекус',4) on conflict(id) do nothing;
alter table public.dishes add column meal_ids text[], add column dish_types text[];
-- Snapshot only changed fields; kept in a non-exposed schema for rollback/audit.
create schema if not exists app_private;

create table app_private.recipe_catalog_integrity as select
 (select count(*) from public.dishes) recipes,
 (select count(*) from public.dish_ingredients) ingredients,
 (select count(*) from public.cook_log) logs,
 (select md5(coalesce(string_agg(to_jsonb(i)::text,'' order by id),'')) from public.dish_ingredients i) ingredients_hash,
 (select md5(coalesce(string_agg(to_jsonb(i)::text,'' order by id),'')) from public.cook_log i) logs_hash;
revoke all on app_private.recipe_catalog_integrity from public,anon,authenticated;

create table app_private.recipe_category_migration as select id,section_id,created_at,updated_at,md5((to_jsonb(d)-'updated_at'-'meal_ids'-'dish_types')::text) as content_hash from public.dishes d;
alter table app_private.recipe_category_migration add column assigned_meals text[],add column assigned_types text[],add column needs_review boolean;
create or replace function app_private.classify_recipe_type(p_title text,p_context text default '') returns text[]
language sql immutable set search_path=pg_catalog as $$
 select coalesce(array_agg(kind order by ordinal),array[case when lower(p_context) ~ 'бульон|варите суп' then 'Суп' else 'Основное блюдо' end]) from (values
('Суп','суп|борщ|щи |^щи$|уха|рассольник|солянка',0),
('Салат','салат|винегрет',1),
('Блины и оладьи','блин|олад|панкейк|сырник',2),
('Блюдо из яиц','омлет|яичниц|шакшук',3),
('Бутерброд','бутерброд|сэндвич|тост|гренк',4),
('Каша','каша',5),
('Пельмени и вареники','пельмен|вареник',6),
('Пицца','пицц',7),
('Паста','паста|макарон|спагетти',8),
('Напиток','смузи|компот|морс|коктейль|кисель',9),
('Выпечка','вафл|пирог|булоч|кекс|печень',10),
('Десерт','десерт|творог с|творожная запеканка|йогурт с',11),
('Соус','^соус',12),
('Гарнир','^пюре|^рис отвар|^гречка отвар',13)
 ) rules(kind,pattern,ordinal) where lower(p_title) ~ pattern;
$$;
alter table public.dishes disable trigger dishes_touch;
update public.dishes d set meal_ids=case when section_id in ('lunch','dinner') then array['lunch','dinner'] else array[section_id] end,
 dish_types=app_private.classify_recipe_type(title,coalesce(notes,'')||' '||array_to_string(steps,' ')||' '||coalesce((select string_agg(name,' ') from public.dish_ingredients where dish_id=d.id),''));
update public.dishes set meal_ids=array_append(meal_ids,'snack') where dish_types && array['Бутерброд','Десерт','Блины и оладьи','Выпечка','Напиток'] and not ('snack'=any(meal_ids));
update app_private.recipe_category_migration a set assigned_meals=d.meal_ids,assigned_types=d.dish_types,needs_review=d.dish_types=array['Основное блюдо'] from public.dishes d where d.id=a.id;
-- Preserve the original content timestamps during classification.
update public.dishes d set updated_at=a.updated_at from app_private.recipe_category_migration a where d.id=a.id;
alter table public.dishes enable trigger dishes_touch;
alter table public.dishes alter column meal_ids set not null, alter column dish_types set not null;
alter table public.dishes add constraint dishes_meal_ids_valid check(cardinality(meal_ids)>0 and meal_ids <@ array['breakfast','lunch','dinner','snack']::text[] and array_position(meal_ids,null) is null),
 add constraint dishes_dish_types_valid check(cardinality(dish_types)>0 and dish_types <@ array['Суп','Салат','Основное блюдо','Гарнир','Каша','Блюдо из яиц','Бутерброд','Блины и оладьи','Закуска','Десерт','Выпечка','Напиток','Пицца','Пельмени и вареники','Паста','Соус']::text[] and array_position(dish_types,null) is null);
create index dishes_meal_ids_idx on public.dishes using gin(meal_ids);
create index dishes_dish_types_idx on public.dishes using gin(dish_types);
-- Old clients and backup files may omit category arrays. Explicit empty arrays fail checks.
create or replace function app_private.fill_recipe_categories() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.meal_ids is null then new.meal_ids:=array[new.section_id]; end if;
 if new.dish_types is null then new.dish_types:=app_private.classify_recipe_type(new.title,coalesce(new.notes,'')||' '||array_to_string(new.steps,' ')); end if;
 return new;
end $$;
create trigger dishes_fill_categories before insert or update on public.dishes for each row execute function app_private.fill_recipe_categories();
create or replace view public.dishes_full with (security_invoker=true) as
select d.id,d.title,d.section_id,d.time_min,d.steps,d.notes,
coalesce(jsonb_agg(jsonb_build_object('name',di.name,'amount',di.amount,'unit',di.unit) order by di.sort_order) filter(where di.id is not null),'[]'::jsonb) ingredients,
d.image_path,d.calories,d.meal_ids,d.dish_types,d.created_at
from public.dishes d left join public.dish_ingredients di on di.dish_id=d.id group by d.id;
revoke all on app_private.recipe_category_migration from public,anon,authenticated;
revoke all on function app_private.classify_recipe_type(text,text) from public,anon;
grant usage on schema app_private to authenticated;
grant execute on function app_private.classify_recipe_type(text,text) to authenticated;
notify pgrst,'reload schema';

create or replace function public.restore_backup(p_fridge jsonb, p_dishes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, pg_temp
as $$
declare
  v_entry jsonb;
  v_ingredient jsonb;
  v_old public.fridge_items%rowtype;
  v_new public.fridge_items%rowtype;
  v_operation uuid := gen_random_uuid();
  v_dish_id uuid;
  v_name text;
  v_unit text;
  v_amount numeric;
  v_total numeric;
  v_priced numeric;
  v_fridge_count integer := 0;
  v_dish_count integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_fridge is null or jsonb_typeof(p_fridge) <> 'array' then raise exception 'Backup fridge must be an array'; end if;
  if p_dishes is null or jsonb_typeof(p_dishes) <> 'array' then raise exception 'Backup dishes must be an array'; end if;

  lock table public.fridge_items in share row exclusive mode;
  lock table public.dishes in share row exclusive mode;

  for v_old in select * from public.fridge_items order by id loop
    perform app_private.write_product_movement(
      v_operation, v_old.id, v_old.name, v_old.unit, 'adjustment', 'json',
      -v_old.amount, -v_old.total_cost, -v_old.priced_amount, 0, 0, 0
    );
  end loop;
  delete from public.fridge_items;
  delete from public.dishes;

  for v_entry in select value from jsonb_array_elements(p_fridge) loop
    v_name := btrim(v_entry->>'name');
    v_unit := v_entry->>'unit';
    v_amount := nullif(v_entry->>'amount', '')::numeric;
    v_total := coalesce(nullif(v_entry->>'total_cost', '')::numeric, 0);
    v_priced := coalesce(nullif(v_entry->>'priced_amount', '')::numeric, 0);
    if v_name = '' or length(v_name) > 80 or v_amount is null or v_amount <= 0
      or v_unit not in ('г', 'мл', 'шт') or v_total < 0 or v_priced < 0
      or v_priced > v_amount or (v_priced = 0 and v_total <> 0) then
      raise exception 'Invalid backup fridge item';
    end if;

    insert into public.fridge_items(
      name, amount, unit, expires_at, last_purchase_price, total_cost, priced_amount
    ) values (
      v_name, v_amount, v_unit, nullif(v_entry->>'expires_at', '')::date,
      nullif(v_entry->>'last_purchase_price', '')::numeric, round(v_total, 4), v_priced
    ) returning * into v_new;
    perform app_private.write_product_movement(
      v_operation, v_new.id, v_new.name, v_new.unit, 'adjustment', 'json',
      v_new.amount, v_new.total_cost, v_new.priced_amount,
      v_new.amount, v_new.total_cost, v_new.priced_amount
    );
    v_fridge_count := v_fridge_count + 1;
  end loop;

  for v_entry in select value from jsonb_array_elements(p_dishes) loop
    if btrim(v_entry->>'title') = '' or btrim(v_entry->>'section_id') = ''
      or jsonb_typeof(coalesce(v_entry->'steps', '[]'::jsonb)) <> 'array'
      or jsonb_typeof(coalesce(v_entry->'ingredients', '[]'::jsonb)) <> 'array' then
      raise exception 'Invalid backup dish';
    end if;
    v_dish_id := gen_random_uuid();
    insert into public.dishes(id, title, section_id, time_min, steps, notes, calories, meal_ids, dish_types, image_path)
    values (
      v_dish_id,
      btrim(v_entry->>'title'),
      v_entry->>'section_id',
      nullif(v_entry->>'time_min', '')::integer,
      array(select jsonb_array_elements_text(coalesce(v_entry->'steps', '[]'::jsonb))),
      nullif(v_entry->>'notes', ''),
      nullif(v_entry->>'calories', '')::numeric,
      case when jsonb_typeof(v_entry->'meal_ids')='array' then array(select jsonb_array_elements_text(v_entry->'meal_ids')) else null end,
      case when jsonb_typeof(v_entry->'dish_types')='array' then array(select jsonb_array_elements_text(v_entry->'dish_types')) else null end,
      nullif(v_entry->>'image_path','')
    );

    for v_ingredient in select value from jsonb_array_elements(coalesce(v_entry->'ingredients', '[]'::jsonb)) loop
      v_name := btrim(v_ingredient->>'name');
      v_unit := v_ingredient->>'unit';
      v_amount := nullif(v_ingredient->>'amount', '')::numeric;
      if v_name = '' or v_amount is null or v_amount <= 0 or v_unit not in ('г', 'мл', 'шт') then
        raise exception 'Invalid backup ingredient';
      end if;
      insert into public.dish_ingredients(dish_id, name, amount, unit, sort_order)
      values (
        v_dish_id, v_name, v_amount, v_unit,
        coalesce(nullif(v_ingredient->>'sort_order', '')::integer, 0)
      );
    end loop;
    v_dish_count := v_dish_count + 1;
  end loop;

  return jsonb_build_object(
    'success', true,
    'fridge', v_fridge_count,
    'dishes', v_dish_count,
    'operation_id', v_operation
  );
end;
$$;

revoke all on function public.restore_backup(jsonb, jsonb) from public, anon;
grant execute on function public.restore_backup(jsonb, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';

-- Abort the transaction if migration modified recipe contents or related data.
do $$begin
 if exists(select from public.dishes d join app_private.recipe_category_migration a using(id)
 where md5((to_jsonb(d)-'meal_ids'-'dish_types'-'updated_at')::text)<>a.content_hash or d.updated_at is distinct from a.updated_at)
 then raise exception 'Recipe content changed during category migration'; end if;
 if exists(select from app_private.recipe_catalog_integrity a where
 a.recipes<>(select count(*) from public.dishes) or a.ingredients<>(select count(*) from public.dish_ingredients) or a.logs<>(select count(*) from public.cook_log)
 or a.ingredients_hash<>(select md5(coalesce(string_agg(to_jsonb(i)::text,'' order by id),'')) from public.dish_ingredients i)
 or a.logs_hash<>(select md5(coalesce(string_agg(to_jsonb(i)::text,'' order by id),'')) from public.cook_log i))
 then raise exception 'Related data changed during category migration';end if;
end$$;
