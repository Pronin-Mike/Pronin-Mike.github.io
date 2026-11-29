-- Isolated local database only: inject a failure after the first debit.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
create function pg_temp.fail_second_movement() returns trigger language plpgsql as $$
begin
  if new.product_name like '__FR015_Z_failure_%' then raise exception 'Injected second movement failure'; end if;
  return new;
end $$;
create trigger fr015_injected_failure before insert on public.product_movements
for each row execute function pg_temp.fail_second_movement();
do $$
declare d uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); got_error boolean:=false;
begin
  insert into dishes(id,title,section_id) values(d,'Atomic write failure','lunch');
  insert into dish_ingredients(dish_id,name,amount,unit,sort_order) values
    (d,'__FR015_A_failure_'||d,100,'г',0),(d,'__FR015_Z_failure_'||d,100,'г',1);
  insert into fridge_items(name,amount,unit,total_cost,priced_amount) values
    ('__FR015_A_failure_'||d,1000,'г',400,1000),('__FR015_Z_failure_'||d,1000,'г',400,1000);
  begin
    perform public.cook_dish(d,op);
  exception when others then got_error:=true;
  end;
  if not got_error then raise exception 'Expected injected error'; end if;
  if exists(select 1 from fridge_items where name in ('__FR015_A_failure_'||d,'__FR015_Z_failure_'||d) and (amount<>1000 or total_cost<>400 or priced_amount<>1000))
    or exists(select 1 from product_movements where operation_id=op)
    or exists(select 1 from app_private.cook_operations where operation_id=op)
    or exists(select 1 from cook_log where dish_id=d)
  then raise exception 'Partial transaction escaped rollback'; end if;
end $$;
rollback;
select 'PASS: second movement failure rolls back first debit, costs, history, log, and operation claim' verification;
