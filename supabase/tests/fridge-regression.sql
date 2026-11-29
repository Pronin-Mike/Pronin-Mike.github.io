begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
set local role authenticated;
do $$
declare v_item public.fridge_items%rowtype; v_count integer; v_before integer; v_movements integer;
begin
  select * into v_item from jsonb_populate_record(null::public.fridge_items, public.mutate_fridge_item(null,'__fridge_regression_' || gen_random_uuid(),10000,'мл',date '2027-12-01',90,'create'));
  perform public.mutate_fridge_item(v_item.id,v_item.name,9000,'мл',date '2027-12-01',null,'adjust');
  perform public.mutate_fridge_item(v_item.id,v_item.name,8000,'мл',current_date-800,null,'adjust');
  perform public.mutate_fridge_item(v_item.id,v_item.name,7000,'мл',null,null,'adjust');
  if not exists(select 1 from public.fridge_items where id=v_item.id and amount=7000 and expires_at is null) then raise exception 'Edit regression'; end if;
  select count(*) into v_before from public.fridge_items;
  select count(*) into v_movements from public.product_movements;
  v_count:=public.clear_fridge();
  if v_count<>v_before or exists(select 1 from public.fridge_items) then raise exception 'Clear count regression'; end if;
  if (select count(*) from public.product_movements)<>v_movements+v_before then raise exception 'Clear history regression'; end if;
  if exists(select 1 from public.product_movements where fridge_item_id is not null) then raise exception 'History FK regression'; end if;
  if public.clear_fridge()<>0 then raise exception 'Empty clear regression'; end if;
end $$;
reset role;
rollback;
select 'PASS: future/old/null expiry edits, clear count/history/FK, empty clear; all writes rolled back' verification;
