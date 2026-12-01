-- Run in the isolated cooking harness. All fixtures are rolled back.
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
do $$
declare d uuid := gen_random_uuid(); op uuid := gen_random_uuid(); r jsonb;
begin
  if public.ingredient_name_key('  ЛУК   РЕПЧАТЫЙ ') <> public.ingredient_name_key('лук')
    or public.ingredient_name_key('свинина') <> public.ingredient_name_key('мякоть свинины')
    or public.ingredient_name_key('лук зелёный') = public.ingredient_name_key('лук')
    or public.ingredient_name_key('фарш свиной') = public.ingredient_name_key('свинина') then
    raise exception 'Alias keys mismatch';
  end if;
  insert into public.dishes(id,title,section_id) values(d,'__alias_test','lunch');
  insert into public.dish_ingredients(dish_id,name,amount,unit,sort_order)
    values(d,'лук репчатый',80,'г',0),(d,'репчатый лук',40,'г',1),(d,'свинина мякоть',100,'г',2);
  insert into public.fridge_items(name,amount,unit,total_cost,priced_amount,expires_at) values
    ('лук',50,'г',10,50,current_date+1),('лук репчатый',70,'г',14,70,null),
    ('лук',500,'г',100,500,current_date-1),('свинина',150,'г',60,150,null);
  r := public.cook_dish(d,op);
  if not (r->>'success')::boolean or (r->>'cost')::numeric <> 64
    or jsonb_array_length(r->'movements') <> 3 then raise exception 'Alias consumption failed: %',r; end if;
  if (select sum(amount) from public.fridge_items where public.ingredient_name_key(name)='лук') <> 500
    or (select amount from public.fridge_items where name='свинина') <> 50 then
    raise exception 'Wrong stock remaining';
  end if;
  if public.cook_dish(d,op) <> r then raise exception 'Idempotency failed'; end if;
  r := public.cook_dish(d,gen_random_uuid());
  if (r->>'success')::boolean then raise exception 'Expired stock accepted'; end if;
end $$;
rollback;
select 'PASS: aliases, combined demand, multiple lots, expiry, cost and idempotency' verification;
