-- Safe post-deployment smoke check: ALL business writes are rolled back.
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
set local role authenticated;
select public.create_receipt_draft('a2ad2207-800b-4cbe-b64f-b7a5ff10fc45','{"store":"Другой магазин","source":"text"}');
select public.import_receipt('a2ad2207-800b-4cbe-b64f-b7a5ff10fc45','[{"line_number":1,"raw_name":"__receipt_verification_a2ad2207","normalized_name":"__receipt_verification_a2ad2207","fridge_amount":930,"fridge_unit":"мл","total_price":90,"include_in_fridge":true,"match_status":"manual","totals_reviewed":true}]');
select public.import_receipt('a2ad2207-800b-4cbe-b64f-b7a5ff10fc45','[{"line_number":1,"raw_name":"__receipt_verification_a2ad2207","normalized_name":"__receipt_verification_a2ad2207","fridge_amount":930,"fridge_unit":"мл","total_price":90,"include_in_fridge":true,"match_status":"manual","totals_reviewed":true}]');
reset role;
do $$begin
  if not exists(select 1 from public.fridge_items where name='__receipt_verification_a2ad2207' and amount=930 and total_cost=90 and priced_amount=930) then raise exception 'Smoke quantity/cost failed'; end if;
  if (select count(*) from public.product_movements where receipt_id='a2ad2207-800b-4cbe-b64f-b7a5ff10fc45')<>1 then raise exception 'Smoke idempotency failed'; end if;
end$$;
rollback;
select 'PASS: authenticated draft, atomic import, idempotency; all writes rolled back' as verification;
