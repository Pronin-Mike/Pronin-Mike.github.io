create function pg_temp.assert_price(p_name text,p_unit text,p_expected numeric) returns void language plpgsql as $$
declare v_price numeric;
begin
  select unit_price into v_price from public.product_last_prices where name_key=public.ingredient_name_key(p_name) and unit=p_unit;
  if v_price is distinct from p_expected then raise exception 'Price for %/%: expected %, got %',p_name,p_unit,p_expected,v_price; end if;
end $$;
-- Backfill groups aliases; real history takes precedence over current stock averages.
select pg_temp.assert_price('мука','г',0.2);
select pg_temp.assert_price('рис','г',0.25);
select pg_temp.assert_price('соль','г',0.03);
do $$ begin
  if not exists(select 1 from public.product_last_prices where name_key='мука' and source='purchase') then raise exception 'History not recovered'; end if;
end $$;

-- Authenticated RPC must be able to update prices without granting clients table writes.
set role authenticated;
select public.mutate_fridge_item(null,'картошка',500,'г',null,50,'create');
select count(*) from public.product_last_prices;
do $$ begin
  begin
    update public.product_last_prices set unit_price=999;
    raise exception 'Unexpected write access';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.assert_price('картофель','г',0.1);
-- A second purchase remembers the new unit price, not the combined stock average.
select public.mutate_fridge_item((select id from public.fridge_items where name='картошка'),'картошка',250,'г',null,50,'sum');
select pg_temp.assert_price('картофель','г',0.2);
-- Missing price preserves the last known price, while zero is a genuine price.
select public.mutate_fridge_item((select id from public.fridge_items where name='картошка'),'картошка',100,'г',null,null,'sum');
select pg_temp.assert_price('картофель','г',0.2);
select public.waste_product((select id from public.fridge_items where name='картошка'),850);
select pg_temp.assert_price('картофель','г',0.2);
select public.mutate_fridge_item(null,'картошка',200,'г',null,null,'create');
select public.delete_fridge_item((select id from public.fridge_items where name='картошка'));
select pg_temp.assert_price('картофель','г',0.2);
select public.mutate_fridge_item(null,'картофель',200,'г',null,0,'create');
select pg_temp.assert_price('картофель','г',0);
select public.mutate_fridge_item(null,'картофель',2,'шт',null,40,'create');
select pg_temp.assert_price('картофель','шт',20);
select pg_temp.assert_price('картофель','г',0);

-- A rolled-back purchase must not leak its price.
do $$ begin
  begin
    perform public.mutate_fridge_item(null,'картофель',500,'г',null,500,'create');
    perform pg_temp.assert_price('картофель','г',1);
    raise exception 'forced rollback' using errcode='ZX001';
  exception when sqlstate 'ZX001' then null; end;
end $$;
select pg_temp.assert_price('картофель','г',0);

-- Receipt purchases and idempotent replay use the same persistent price memory.
insert into public.receipts(id,user_id,source,status,total_amount)
values('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','text','draft',120);
select public.import_receipt('10000000-0000-4000-8000-000000000001',
 '[{"line_number":1,"raw_name":"молоко","normalized_name":"молоко","fridge_amount":1000,"fridge_unit":"мл","total_price":120,"include_in_fridge":true,"action":"create"}]');
select pg_temp.assert_price('молоко','мл',0.12);
select public.mutate_fridge_item((select id from public.fridge_items where name='молоко'),'молоко',500,'мл',null,75,'sum');
select pg_temp.assert_price('молоко','мл',0.15);
select public.import_receipt('10000000-0000-4000-8000-000000000001',
 '[{"line_number":1,"raw_name":"молоко","normalized_name":"молоко","fridge_amount":1000,"fridge_unit":"мл","total_price":120,"include_in_fridge":true,"action":"create"}]');
select pg_temp.assert_price('молоко','мл',0.15);
-- Clearing the fridge must not erase the reference prices.
select public.clear_fridge();
select pg_temp.assert_price('молоко','мл',0.15);
select pg_temp.assert_price('картофель','шт',20);
select 'Product price persistence checks passed' as result;
