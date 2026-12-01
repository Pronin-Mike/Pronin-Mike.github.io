-- Group names mirror src/lib/ingredientGroups.json. Inventory names remain unchanged.
create or replace function public.ingredient_name_key(p_name text) returns text
language sql immutable strict security invoker set search_path = pg_catalog
as $$
  select case key
    when 'лук репчатый' then 'лук'
    when 'репчатый лук' then 'лук'
    when 'картошка' then 'картофель'
    when 'филе минтая' then 'минтай'
    when 'минтай филе' then 'минтай'
    when 'филе ментая' then 'минтай'
    when 'ментай' then 'минтай'
    when 'свинина мякоть' then 'свинина'
    when 'свинина (мякоть)' then 'свинина'
    when 'мякоть свинины' then 'свинина'
    when 'свинина мякоть на суп' then 'свинина'
    when 'свиная рулька' then 'свинина'
    when 'рулька свиная' then 'свинина'
    when 'свинина ребра' then 'свинина'
    when 'свиные ребра' then 'свинина'
    when 'ребра свиные' then 'свинина'
    when 'свинина суповой набор' then 'свинина'
    when 'суповой набор свиной' then 'свинина'
    when 'фарш мясной' then 'фарш'
    when 'мясной фарш' then 'фарш'
    when 'свинина фарш' then 'фарш'
    when 'фарш свиной' then 'фарш'
    when 'свиной фарш' then 'фарш'
    when 'фарш куриный' then 'фарш'
    when 'куриный фарш' then 'фарш'
    when 'фарш говяжий' then 'фарш'
    when 'говяжий фарш' then 'фарш'
    when 'фарш свино-говяжий' then 'фарш'
    when 'фарш домашний' then 'фарш'
    when 'яйца' then 'яйцо'
    when 'яйцо куриное' then 'яйцо'
    when 'яйца куриные' then 'яйцо'
    when 'мука пшеничная' then 'мука'
    when 'пшеничная мука' then 'мука'
    when 'филе куриное' then 'куриное филе'
    when 'куриная грудка' then 'куриное филе'
    when 'грудка куриная' then 'куриное филе'
    when 'филе куриной грудки' then 'куриное филе'
    when 'бедро куриное' then 'куриное бедро'
    when 'бедра куриные' then 'куриное бедро'
    when 'куриные бедра' then 'куриное бедро'
    when 'курица суповые части' then 'курица суповой набор'
    when 'суповой набор куриный' then 'курица суповой набор'
    when 'горох колотый' then 'горох'
    when 'крупа манная' then 'манка'
    when 'манная крупа' then 'манка'
    when 'овсяные хлопья' then 'овсянка'
    when 'капуста белокочанная' then 'капуста'
    when 'белокочанная капуста' then 'капуста'
    when 'помидоры' then 'помидор'
    when 'томат' then 'помидор'
    when 'томаты' then 'помидор'
    when 'огурцы' then 'огурец'
    else case
      when key ~ '(^|[[:space:](),-])фарш($|[[:space:](),-])' then 'фарш'
      when key ~ '(^|[[:space:](),-])(свинина|свиной|свиная|свиные|свиное)($|[[:space:](),-])' then 'свинина'
      when key ~ '(^|[[:space:](),-])(картофель|картошка)($|[[:space:](),-])' then 'картофель'
      when key ~ '(^|[[:space:](),-])(минтай|минтая|ментай|ментая)($|[[:space:](),-])' then 'минтай'
      else key end end
  from (select replace(regexp_replace(lower(btrim(p_name)), '\s+', ' ', 'g'), 'ё', 'е') key) normalized;
$$;
revoke all on function public.ingredient_name_key(text) from public, anon;
grant execute on function public.ingredient_name_key(text) to authenticated, service_role;

create or replace function public.cook_dish(
  p_dish_id uuid,
  p_operation_id uuid,
  p_usage jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_claimed boolean := false;
  v_existing app_private.cook_operations%rowtype;
  v_ing record;
  v_item public.fridge_items%rowtype;
  v_missing jsonb := '[]'::jsonb;
  v_movements jsonb := '[]'::jsonb;
  v_cost numeric;
  v_priced numeric;
  v_total_cost numeric := 0;
  v_complete boolean := true;
  v_after_amount numeric;
  v_after_cost numeric;
  v_after_priced numeric;
  v_result jsonb;
  v_requirements jsonb;
  v_plan jsonb;
  v_usage jsonb;
  v_entry jsonb;
  v_recipe jsonb;
  v_have numeric;
  v_remaining numeric;
  v_take numeric;
  v_any boolean;
  v_fresh boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_dish_id is null or p_operation_id is null then raise exception 'Dish id and operation id are required'; end if;

  insert into app_private.cook_operations(operation_id, created_by, dish_id, request_usage)
  values (p_operation_id, v_user_id, p_dish_id, p_usage)
  on conflict (operation_id) do nothing
  returning true into v_claimed;

  if not coalesce(v_claimed, false) then
    select * into v_existing from app_private.cook_operations
    where operation_id = p_operation_id for update;
    if not found or v_existing.created_by <> v_user_id or v_existing.dish_id <> p_dish_id then
      raise exception 'Operation id conflict';
    end if;
    if v_existing.result is null then raise exception 'Operation result is unavailable'; end if;
    if v_existing.result ? 'usage' and v_existing.request_usage is distinct from p_usage then raise exception 'Operation payload conflict'; end if;
    return v_existing.result;
  end if;

  if not exists (select 1 from public.dishes where id = p_dish_id) then raise exception 'Dish not found'; end if;

  -- Freeze recipe rows while validating the submitted snapshot.
  perform 1 from public.dishes where id=p_dish_id for share;
  perform 1 from public.dish_ingredients where dish_id=p_dish_id order by sort_order,id for share;
  select coalesce(jsonb_agg(jsonb_build_object('index',idx,'ingredient_id',id,'name',name,'unit',unit,'recipe_amount',amount,'amount',amount) order by idx),'[]'::jsonb)
  into v_plan from (select *,row_number() over(order by sort_order,id)-1 idx from public.dish_ingredients where dish_id=p_dish_id) plan;
  v_usage:=coalesce(p_usage,v_plan);
  if jsonb_typeof(v_usage)<>'array' or jsonb_array_length(v_usage)<>jsonb_array_length(v_plan) then raise exception 'Invalid usage'; end if;
  if (select count(distinct entry->>'index') from jsonb_array_elements(v_usage) entry)<>jsonb_array_length(v_plan) then raise exception 'Duplicate ingredient'; end if;
  for v_entry in select value from jsonb_array_elements(v_usage) loop
    if jsonb_typeof(v_entry)<>'object' or coalesce(v_entry->>'index','') !~ '^[0-9]+$' then raise exception 'Invalid ingredient'; end if;
    if exists(select 1 from jsonb_object_keys(v_entry) k where k not in ('index','ingredient_id','name','unit','recipe_amount','amount','product_id')) then raise exception 'Unexpected usage field'; end if;
    v_recipe:=v_plan->(v_entry->>'index')::integer;
    if v_recipe is null or (v_entry ? 'ingredient_id' and v_entry->>'ingredient_id' is distinct from v_recipe->>'ingredient_id')
      or v_entry->>'name' is distinct from v_recipe->>'name' or v_entry->>'unit' is distinct from v_recipe->>'unit'
      or (v_entry->>'recipe_amount')::numeric is distinct from (v_recipe->>'recipe_amount')::numeric then raise exception 'Recipe changed'; end if;
    if jsonb_typeof(v_entry->'amount') is distinct from 'number' or (v_entry->>'amount')::numeric<0 or (v_entry->>'amount')::numeric>10000000
      or (v_entry->>'amount')::numeric<>round((v_entry->>'amount')::numeric,2) then raise exception 'Invalid amount'; end if;
  end loop;
  -- Explicit selections must cover all used ingredients, never mix allocation modes.
  if exists(select 1 from jsonb_array_elements(v_usage) e where (e->>'amount')::numeric>0 and e ? 'product_id')
    and exists(select 1 from jsonb_array_elements(v_usage) e where (e->>'amount')::numeric>0 and not (e ? 'product_id')) then
    raise exception 'Product selection required';
  end if;
  for v_entry in select value from jsonb_array_elements(v_usage) loop
    if v_entry ? 'product_id' then
      if jsonb_typeof(v_entry->'product_id') is distinct from 'string'
        or (v_entry->>'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Invalid selected product';
      end if;
      v_recipe := v_plan->(v_entry->>'index')::integer;
      if (v_entry->>'amount')::numeric>0 and not exists(select 1 from public.fridge_items f
        where f.id=(v_entry->>'product_id')::uuid and f.unit=v_recipe->>'unit'
          and public.ingredient_name_key(f.name)=public.ingredient_name_key(v_recipe->>'name')) then
        raise exception 'Invalid selected product';
      end if;
    end if;
  end loop;
  -- Names/units derive from the frozen recipe. Product IDs only narrow its group.
  select coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'normalized_name',normalized_name,'name',name,'unit',unit,'amount',amount) order by normalized_name,unit),'[]'::jsonb)
  into v_requirements from (
    select (entry->>'product_id')::uuid product_id,public.ingredient_name_key(recipe->>'name') normalized_name,min(recipe->>'name') name,recipe->>'unit' unit,sum((entry->>'amount')::numeric) amount
    from jsonb_array_elements(v_usage) entry
    cross join lateral (select v_plan->(entry->>'index')::integer recipe) plan
    where (entry->>'amount')::numeric>0
    group by (entry->>'product_id')::uuid,public.ingredient_name_key(recipe->>'name'),recipe->>'unit'
  ) requirements;
  -- Lock all possible stock rows in UUID order, matching other inventory RPCs.
  perform 1 from public.fridge_items f where exists(select 1 from jsonb_array_elements(v_requirements) r
    where public.ingredient_name_key(f.name)=r->>'normalized_name' and f.unit=r->>'unit' and (r->>'product_id' is null or f.id=(r->>'product_id')::uuid)) order by f.id for update;
  -- Aggregate duplicate recipe rows and lock products in deterministic order.
  for v_ing in
    select * from jsonb_to_recordset(v_requirements)
      as requirement(product_id uuid, normalized_name text, name text, unit text, amount numeric)
  loop
    select coalesce(sum(amount) filter (where expires_at is null or expires_at >= current_date), 0), count(*) > 0, coalesce(bool_or(expires_at is null or expires_at >= current_date), false)
    into v_have, v_any, v_fresh from public.fridge_items
    where public.ingredient_name_key(name) = v_ing.normalized_name and unit = v_ing.unit and (v_ing.product_id is null or id = v_ing.product_id);
    if v_ing.product_id is null and v_ing.normalized_name in ('свинина','фарш')
      and (select count(distinct lower(btrim(name))) from public.fridge_items
        where public.ingredient_name_key(name)=v_ing.normalized_name and unit=v_ing.unit
          and amount>0 and (expires_at is null or expires_at>=current_date))>1 then
      raise exception 'Product selection required';
    end if;
    if v_have < v_ing.amount then
      v_missing := v_missing || jsonb_build_object('name', v_ing.name, 'need', v_ing.amount,
        'have', v_have, 'unit', v_ing.unit, 'reason',
        case when not v_any then 'absent' when not v_fresh then 'expired' else 'short' end);
    end if;
  end loop;

  if jsonb_array_length(v_missing) > 0 then
    v_result := jsonb_build_object('success', false, 'operation_id', p_operation_id, 'missing', v_missing);
    update app_private.cook_operations set result = v_result where operation_id = p_operation_id;
    return v_result;
  end if;

  for v_ing in
    select * from jsonb_to_recordset(v_requirements)
      as requirement(product_id uuid, normalized_name text, name text, unit text, amount numeric)
  loop
    v_remaining := v_ing.amount;
    for v_item in select * from public.fridge_items
      where public.ingredient_name_key(name) = v_ing.normalized_name and unit = v_ing.unit and (v_ing.product_id is null or id = v_ing.product_id)
        and (expires_at is null or expires_at >= current_date) and amount > 0
      order by expires_at nulls last, id for update
    loop
      exit when v_remaining <= 0;
      v_take := least(v_remaining, v_item.amount);

      v_cost := case when v_take = v_item.amount then v_item.total_cost else round(v_item.total_cost * v_take / v_item.amount, 4) end;
      v_priced := case when v_take = v_item.amount then v_item.priced_amount else v_item.priced_amount * v_take / v_item.amount end;
      v_after_amount := v_item.amount - v_take;
      v_after_cost := greatest(0, v_item.total_cost - v_cost);
      v_after_priced := greatest(0, v_item.priced_amount - v_priced);

      -- Write history while the FK target still exists. ON DELETE SET NULL then preserves it.
      perform app_private.write_product_movement(
        p_operation_id, v_item.id, v_item.name, v_item.unit, 'cook', 'cook',
        -v_take, -v_cost, -v_priced, v_after_amount, v_after_cost, v_after_priced,
        null, p_dish_id
      );

      if v_after_amount = 0 then
        delete from public.fridge_items where id = v_item.id;
      else
        update public.fridge_items set amount = v_after_amount, total_cost = v_after_cost,
          priced_amount = v_after_priced where id = v_item.id;
      end if;

      v_total_cost := v_total_cost + v_cost;
      v_complete := v_complete and (v_priced = v_take);
      v_movements := v_movements || jsonb_build_object(
        'item_id', v_item.id, 'name', v_item.name, 'unit', v_item.unit,
        'amount', v_take, 'cost', v_cost, 'cost_complete', v_priced = v_take,
        'remaining_amount', v_after_amount
      );
      v_remaining := v_remaining - v_take;
    end loop;
    if v_remaining > 0 then raise exception 'Stock changed'; end if;
  end loop;

  insert into public.cook_log(dish_id) values (p_dish_id);
  v_result := jsonb_build_object(
    'success', true, 'operation_id', p_operation_id, 'dish_id', p_dish_id,
    'usage', v_usage, 'planned', v_plan, 'cost', round(v_total_cost, 4), 'cost_complete', v_complete, 'movements', v_movements
  );
  update app_private.cook_operations set result = v_result where operation_id = p_operation_id;
  return v_result;
end;
$$;

revoke all on function public.cook_dish(uuid, uuid, jsonb) from public, anon;
grant execute on function public.cook_dish(uuid, uuid, jsonb) to authenticated, service_role;



notify pgrst,'reload schema';
