begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
create function pg_temp.selection_payload(d uuid, p uuid, a numeric) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('index',idx,'ingredient_id',id,'name',name,'unit',unit,
    'recipe_amount',amount,'amount',a,'product_id',p) order by idx)
  from (select *,row_number() over(order by sort_order,id)-1 idx from public.dish_ingredients where dish_id=d) items
$$;
create function pg_temp.selection_error(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'Expected selection rejection: %',q;
end $$;
do $$
declare d uuid:=gen_random_uuid(); meat uuid:=gen_random_uuid(); ribs uuid:=gen_random_uuid();
  fish uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); r jsonb; payload jsonb;
begin
  if public.ingredient_name_key('Картошка') <> public.ingredient_name_key('Картофель')
    or public.ingredient_name_key('Свинина шея охлажденная') <> 'свинина'
    or public.ingredient_name_key('Фарш смешанный охлажденный') <> 'фарш'
    or public.ingredient_name_key('Лопатка свиная') <> 'свинина'
    or public.ingredient_name_key('Филе ментая') <> public.ingredient_name_key('минтай')
    or public.ingredient_name_key('Фарш мясной') <> public.ingredient_name_key('Свинина фарш') then
    raise exception 'Backup names do not match';
  end if;
  insert into public.dishes(id,title,section_id) values(d,'__selection_test','lunch');
  insert into public.dish_ingredients(dish_id,name,amount,unit,sort_order) values(d,'Свинина',100,'г',0);
  insert into public.fridge_items(id,name,amount,unit,total_cost,priced_amount,expires_at) values
    (meat,'Свинина мякоть на суп',500,'г',250,500,null),
    (ribs,'Свинина ребра',200,'г',60,200,null),
    (fish,'Филе ментая',600,'г',300,600,null),
    (expired,'Свиная рулька',500,'г',200,500,current_date-1);
  -- No broad automatic choice while multiple variants exist.
  perform pg_temp.selection_error(format('select public.cook_dish(%L,%L)',d,gen_random_uuid()));
  payload:=pg_temp.selection_payload(d,ribs,100);
  r:=public.cook_dish(d,op,payload);
  if not (r->>'success')::boolean or (r->>'cost')::numeric<>30
    or (r->'movements'->0->>'item_id')::uuid<>ribs then raise exception 'Wrong selected stock/cost: %',r; end if;
  if (select amount from public.fridge_items where id=ribs)<>100
    or (select amount from public.fridge_items where id=meat)<>500 then raise exception 'Wrong product debited'; end if;
  if public.cook_dish(d,op,payload)<>r then raise exception 'Selected usage not idempotent'; end if;
  perform pg_temp.selection_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,op,pg_temp.selection_payload(d,meat,100)));
  perform pg_temp.selection_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),pg_temp.selection_payload(d,fish,100)));
  perform pg_temp.selection_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),pg_temp.selection_payload(d,gen_random_uuid(),100)));
  r:=public.cook_dish(d,gen_random_uuid(),pg_temp.selection_payload(d,expired,100));
  if (r->>'success')::boolean then raise exception 'Expired selection accepted'; end if;
  r:=public.cook_dish(d,gen_random_uuid(),pg_temp.selection_payload(d,ribs,101));
  if (r->>'success')::boolean or (select amount from public.fridge_items where id=ribs)<>100 then raise exception 'Selection shortage wrote stock'; end if;
  -- Two recipe lines sharing one selected stock row must aggregate before validation.
  insert into public.dish_ingredients(dish_id,name,amount,unit,sort_order) values(d,'Свинина мякоть',100,'г',1);
  r:=public.cook_dish(d,gen_random_uuid(),pg_temp.selection_payload(d,ribs,60));
  if (r->>'success')::boolean then raise exception 'Shared stock double counted'; end if;
  payload:=pg_temp.selection_payload(d,ribs,40);
  perform pg_temp.selection_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),payload#-'{0,product_id}'));
  r:=public.cook_dish(d,gen_random_uuid(),payload);
  if not (r->>'success')::boolean or (select amount from public.fridge_items where id=ribs)<>20 then raise exception 'Combined selected demand failed'; end if;
end $$;
rollback;
select 'PASS: selected stock, category checks, cost, stale/expired/short stock, shared demand and replay' verification;
