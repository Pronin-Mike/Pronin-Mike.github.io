-- Local or hosted regression suite. Every fixture and business write is rolled back.
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.expect_error(statement text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then return; end;
  raise exception 'Expected rejection: %',statement;
end $$;
create function pg_temp.fixture() returns uuid language plpgsql as $$
declare d uuid:=gen_random_uuid();
begin
  insert into public.dishes(id,title,section_id) values(d,'__FR015_test',(select id from public.sections order by id limit 1));
  insert into public.dish_ingredients(dish_id,name,amount,unit,sort_order)
  values(d,'__FR015_chicken_'||d,500,'г',0),(d,'__FR015_garlic_'||d,10,'г',1);
  insert into public.fridge_items(name,amount,unit,total_cost,priced_amount)
  values('__FR015_chicken_'||d,1000,'г',400,1000),('__FR015_garlic_'||d,100,'г',10,100);
  return d;
end $$;
create function pg_temp.usage(d uuid,a numeric,b numeric) returns jsonb language sql as $$
select jsonb_agg(jsonb_build_object('index',idx,'ingredient_id',id,'name',name,'unit',unit,'recipe_amount',amount,'amount',case when idx=0 then a else b end) order by idx)
from (select *,row_number() over(order by sort_order,id)-1 idx from public.dish_ingredients where dish_id=d) items
$$;
do $$
declare d uuid; op uuid; r jsonb; again jsonb; payload jsonb; before_recipe jsonb; a numeric; previous_user text; other_user text;
begin
  foreach a in array array[500,300,700,0,1000,1.12]::numeric[] loop
    d:=pg_temp.fixture(); op:=gen_random_uuid(); payload:=pg_temp.usage(d,a,0);
    select jsonb_agg(to_jsonb(i) order by i.id) into before_recipe from public.dish_ingredients i where dish_id=d;
    r:=public.cook_dish(d,op,payload);
    perform pg_temp.assert_true((r->>'success')::boolean,'T01-05/T09 actual consumption');
    perform pg_temp.assert_true((r->>'cost')::numeric=round(a*.4,4),'T16 weighted cost');
    if a=1000 then
      perform pg_temp.assert_true(not exists(select 1 from public.fridge_items where name='__FR015_chicken_'||d),'full deletion');
    else
      perform pg_temp.assert_true(exists(select 1 from public.fridge_items where name='__FR015_chicken_'||d and amount=1000-a and total_cost=400-round(a*.4,4) and priced_amount=1000-a),'quantity/cost/priced remainder');
    end if;
    perform pg_temp.assert_true(exists(select 1 from public.fridge_items where name='__FR015_garlic_'||d and amount=100),'excluded stock unchanged');
    perform pg_temp.assert_true(not exists(select 1 from public.product_movements where operation_id=op and product_name='__FR015_garlic_'||d),'no fictitious excluded movement');
    perform pg_temp.assert_true((select count(*) from public.product_movements where operation_id=op)=case when a>0 then 1 else 0 end,'movement count');
    again:=public.cook_dish(d,op,payload);
    perform pg_temp.assert_true(again=r and (select count(*) from public.cook_log where dish_id=d)=1,'T14/T24 idempotency');
    perform pg_temp.assert_true((select jsonb_agg(to_jsonb(i) order by i.id) from public.dish_ingredients i where dish_id=d)=before_recipe,'T19 recipe unchanged');
    perform pg_temp.assert_true(r->'usage'=payload and jsonb_array_length(r->'planned')=2,'planned/actual/excluded audit');
    perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,op,pg_temp.usage(d,2,0)));
  end loop;
  d:=pg_temp.fixture(); op:=gen_random_uuid(); payload:=pg_temp.usage(d,300,101);
  r:=public.cook_dish(d,op,payload);
  perform pg_temp.assert_true(not (r->>'success')::boolean,'T07/T18 shortage');
  perform pg_temp.assert_true(exists(select 1 from public.fridge_items where name='__FR015_chicken_'||d and amount=1000 and total_cost=400),'T15 all stock unchanged on shortage');
  perform pg_temp.assert_true(not exists(select 1 from public.product_movements where operation_id=op),'no partial history');
  perform pg_temp.assert_true(not exists(select 1 from public.cook_log where dish_id=d),'no failed cook log');
  foreach a in array array[-1,10000001,0.0001]::numeric[] loop
    perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),pg_temp.usage(d,a,0)));
  end loop;
  payload:=pg_temp.usage(d,1,0);
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,index}','"00"')));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,amount}','"NaN"')));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,ingredient_id}',to_jsonb(gen_random_uuid()))));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,unit}','"мл"')));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,recipe_amount}','999')));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_set(payload,'{0,fridge_id}',to_jsonb(gen_random_uuid()))));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),jsonb_build_array(payload->0,payload->0)));
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L,%L::jsonb)',d,gen_random_uuid(),'[]'));
  -- Deleted product and expired product must be rechecked by the server.
  delete from public.fridge_items where name='__FR015_chicken_'||d;
  r:=public.cook_dish(d,gen_random_uuid(),payload);
  perform pg_temp.assert_true(not (r->>'success')::boolean,'deleted product');
  update public.fridge_items set expires_at=current_date-1 where name='__FR015_garlic_'||d;
  r:=public.cook_dish(d,gen_random_uuid(),pg_temp.usage(d,0,1));
  perform pg_temp.assert_true(not (r->>'success')::boolean,'expired product');
  d:=pg_temp.fixture();
  update public.fridge_items set priced_amount=0,total_cost=0 where name='__FR015_chicken_'||d;
  r:=public.cook_dish(d,gen_random_uuid(),pg_temp.usage(d,300,0));
  perform pg_temp.assert_true(not (r->>'cost_complete')::boolean,'T17 unknown price');
  d:=pg_temp.fixture(); op:=gen_random_uuid();
  r:=public.cook_dish(d,op);
  perform pg_temp.assert_true((r->>'success')::boolean and (r->>'cost')::numeric=201,'legacy two argument consumer');
  previous_user:=auth.uid()::text;
  select id::text into other_user from auth.users where id<>auth.uid() order by id limit 1;
  if other_user is not null then
    perform set_config('request.jwt.claim.sub',other_user,true);
    perform pg_temp.expect_error(format('select public.cook_dish(%L,%L)',d,op));
  end if;
  perform set_config('request.jwt.claim.sub','',true);
  perform pg_temp.expect_error(format('select public.cook_dish(%L,%L)',d,gen_random_uuid()));
  perform set_config('request.jwt.claim.sub',previous_user,true);
  perform pg_temp.assert_true(not has_function_privilege('anon','public.cook_dish(uuid,uuid,jsonb)','EXECUTE'),'anonymous denied');
end $$;
rollback;
select 'PASS FR-015: quantities, costs, exclusions, atomicity, history, idempotency, validation, permissions, compatibility (rolled back)' verification;
