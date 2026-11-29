-- Receipt ID is the durable operation ID. Existing data and ownership model are preserved.
alter table public.receipts add column if not exists import_request jsonb;
alter table public.receipts add column if not exists import_result jsonb;
alter table public.receipt_items add column if not exists action text check(action in ('sum','replace','keep','create'));
alter table public.receipt_items add column if not exists expires_at date;
alter table public.receipt_items add column if not exists package_amount numeric check(package_amount>0);
alter table public.receipt_items add column if not exists package_unit text check(package_unit in ('г','мл','шт'));
create or replace function public.import_receipt(
  p_receipt_id uuid, p_items jsonb, p_aliases jsonb default '[]'::jsonb,
  p_conflict_mode text default 'sum'
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, app_private, pg_temp
as $$
declare
  v_receipt public.receipts%rowtype; v_item jsonb; v_alias jsonb;
  v_name text; v_unit text; v_amount numeric; v_price numeric; v_expires date;
  v_ids uuid[]; v_target uuid; v_old public.fridge_items%rowtype; v_new public.fridge_items%rowtype;
  v_sum_amount numeric; v_sum_cost numeric; v_sum_priced numeric; v_sum_expires date;
  v_operation uuid:=p_receipt_id; v_count integer:=0;
  v_action text; v_seen text[]:='{}'; v_key text; v_request jsonb;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Receipt items must be a non-empty array'; end if;
  if p_aliases is null or jsonb_typeof(p_aliases)<>'array' then raise exception 'Aliases must be an array'; end if;
  if p_conflict_mode not in ('replace','keep','sum') then raise exception 'Invalid fridge conflict mode'; end if;
  select * into v_receipt from public.receipts where id=p_receipt_id for update;
  if not found or v_receipt.user_id<>auth.uid() then raise exception 'Receipt not found'; end if;

  perform pg_advisory_xact_lock(hashtextextended('receipt_import_shared_fridge',0));
  v_request:=jsonb_build_object('items',p_items,'aliases',p_aliases,'mode',p_conflict_mode);
  if v_receipt.status='imported' then
    if v_receipt.import_request=v_request then return v_receipt.import_result; end if;
    raise exception 'Receipt already imported with different data';
  end if;
  if v_receipt.status<>'draft' then raise exception 'Only a draft receipt can be imported'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where coalesce((i->>'include_in_fridge')::boolean,false)
    group by lower(btrim(i->>'normalized_name')),i->>'fridge_unit'
    having count(distinct coalesce(i->>'action',p_conflict_mode))>1) then
    raise exception 'Conflicting actions for repeated product';
  end if;
  if (v_receipt.total_amount is null or exists(select 1 from jsonb_array_elements(p_items) i where i->>'total_price' is null)
    or abs((select coalesce(sum((i->>'total_price')::numeric),0) from jsonb_array_elements(p_items) i)-v_receipt.total_amount)>0.02)
    and not coalesce((p_items->0->>'totals_reviewed')::boolean,false) then raise exception 'Receipt totals require explicit review'; end if;
  delete from public.receipt_items where receipt_id=p_receipt_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_action:=coalesce(v_item->>'action',p_conflict_mode);
    if v_action not in ('sum','replace','keep','create') then raise exception 'Invalid item action'; end if;
    if nullif(v_item->>'total_price','')::numeric < 0 or nullif(v_item->>'total_price','')::numeric::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid price'; end if;
    if btrim(coalesce(v_item->>'raw_name',''))='' or btrim(coalesce(v_item->>'normalized_name',''))='' or length(v_item->>'normalized_name')>80 then raise exception 'Item names cannot be empty'; end if;
    insert into public.receipt_items(receipt_id,line_number,raw_name,normalized_name,receipt_quantity,receipt_unit,fridge_amount,fridge_unit,unit_price,total_price,include_in_fridge,match_status,action,expires_at,package_amount,package_unit)
    values(p_receipt_id,(v_item->>'line_number')::integer,v_item->>'raw_name',v_item->>'normalized_name',nullif(v_item->>'receipt_quantity','')::numeric,
      nullif(v_item->>'receipt_unit',''),nullif(v_item->>'fridge_amount','')::numeric,nullif(v_item->>'fridge_unit',''),nullif(v_item->>'unit_price','')::numeric,
      nullif(v_item->>'total_price','')::numeric,coalesce((v_item->>'include_in_fridge')::boolean,false),coalesce(v_item->>'match_status','unmatched'),v_action,nullif(v_item->>'expires_at','')::date,nullif(v_item->>'package_amount','')::numeric,nullif(v_item->>'package_unit',''));
    if not coalesce((v_item->>'include_in_fridge')::boolean,false) then continue; end if;
    v_name:=btrim(v_item->>'normalized_name'); v_unit:=v_item->>'fridge_unit'; v_amount:=nullif(v_item->>'fridge_amount','')::numeric;
    v_price:=round(nullif(v_item->>'total_price','')::numeric,2); v_expires:=nullif(v_item->>'expires_at','')::date;
    if v_amount is null or v_amount<=0 or v_unit is null or v_unit not in ('г','мл','шт') or v_amount::text in ('NaN','Infinity','-Infinity') or v_price<0 then raise exception 'Invalid fridge quantity, unit or price for %',v_name; end if;

    -- Never let client IDs rename or merge unrelated products. Shared fridge is intentional.
    if exists(select 1 from jsonb_array_elements_text(coalesce(v_item->'fridge_ids','[]')) c(id)
      where not exists(select 1 from public.fridge_items f where f.id::text=c.id and f.unit=v_unit and lower(btrim(f.name))=lower(v_name))) then
      raise exception 'Invalid target product';
    end if;
    select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_ids from
      (select id from public.fridge_items where lower(btrim(name))=lower(v_name) and unit=v_unit order by id for update) f;
    v_key:=lower(v_name)||'|'||v_unit;
    if v_action='create' and cardinality(v_ids)>0 and not v_key=any(v_seen) then raise exception 'Product already exists'; end if;
    if v_action='keep' then continue; end if;
    if v_key=any(v_seen) and v_action in ('replace','create') then v_action:='sum'; end if;
    v_seen:=array_append(v_seen,v_key);
    if cardinality(v_ids)>0 then
      v_target:=v_ids[1];
      select sum(amount),sum(total_cost),sum(priced_amount),min(expires_at) into v_sum_amount,v_sum_cost,v_sum_priced,v_sum_expires from public.fridge_items where id=any(v_ids);
      update public.product_movements set fridge_item_id=v_target where fridge_item_id=any(v_ids) and fridge_item_id<>v_target;
      delete from public.fridge_items where id=any(v_ids) and id<>v_target;
      select * into v_old from public.fridge_items where id=v_target for update;
      update public.fridge_items set amount=v_sum_amount,total_cost=v_sum_cost,priced_amount=v_sum_priced,expires_at=v_sum_expires where id=v_target returning * into v_old;
      if v_action='keep' then continue; end if;
      if v_action='replace' then
        perform app_private.write_product_movement(v_operation,v_old.id,v_old.name,v_old.unit,'adjustment','receipt',
          -v_old.amount,-v_old.total_cost,-v_old.priced_amount,0,0,0,p_receipt_id,null);
        update public.fridge_items set name=v_name,amount=v_amount,unit=v_unit,expires_at=v_expires,total_cost=coalesce(v_price,0),
          priced_amount=case when v_price is null then 0 else v_amount end,last_purchase_price=v_price where id=v_target returning * into v_new;
      else
        update public.fridge_items set name=v_name,amount=v_old.amount+v_amount,
          expires_at=case when v_old.expires_at is null then v_expires when v_expires is null then v_old.expires_at else least(v_old.expires_at,v_expires) end,
          total_cost=v_old.total_cost+coalesce(v_price,0),priced_amount=v_old.priced_amount+case when v_price is null then 0 else v_amount end,
          last_purchase_price=coalesce(v_price,v_old.last_purchase_price) where id=v_target returning * into v_new;
      end if;
    else
      insert into public.fridge_items(name,amount,unit,expires_at,total_cost,priced_amount,last_purchase_price)
      values(v_name,v_amount,v_unit,v_expires,coalesce(v_price,0),case when v_price is null then 0 else v_amount end,v_price) returning * into v_new;
    end if;
    perform app_private.write_product_movement(v_operation,v_new.id,v_new.name,v_new.unit,'purchase','receipt',v_amount,coalesce(v_price,0),
      case when v_price is null then 0 else v_amount end,v_new.amount,v_new.total_cost,v_new.priced_amount,p_receipt_id,null);
    v_count:=v_count+1;
  end loop;

  for v_alias in select value from jsonb_array_elements(p_aliases) loop
    if not exists(select 1 from jsonb_array_elements(p_items) i where i->>'match_status'='manual'
      and (i->>'include_in_fridge')::boolean and i->>'normalized_name'=v_alias->>'product_name') then
      raise exception 'Alias must reference a confirmed item';
    end if;
    insert into public.product_aliases(user_id,store,raw_name_key,product_name,package_amount,package_unit)
    values(auth.uid(),nullif(v_alias->>'store',''),v_alias->>'raw_name_key',v_alias->>'product_name',nullif(v_alias->>'package_amount','')::numeric,nullif(v_alias->>'package_unit',''))
    on conflict (user_id,(coalesce(store,'')),raw_name_key) do update set product_name=excluded.product_name,package_amount=excluded.package_amount,package_unit=excluded.package_unit,updated_at=now();
  end loop;
  v_result:=jsonb_build_object('success',true,'imported',v_count,'operation_id',v_operation);
  update public.receipts set import_request=v_request,import_result=v_result,status='imported',imported_at=now() where id=p_receipt_id and status='draft';
  if not found then raise exception 'Receipt status changed during import'; end if;
  return v_result;
end;
$$;


revoke all on function public.import_receipt(uuid,jsonb,jsonb,text) from public,anon;
grant execute on function public.import_receipt(uuid,jsonb,jsonb,text) to authenticated;
-- Derive fiscal identity on the server; client receipt_key is never authoritative.
create or replace function app_private.receipt_identity() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  new.receipt_key:=case when new.fiscal_fn ~ '^\d{16}$' and new.fiscal_fd ~ '^\d{1,10}$' and new.fiscal_fp ~ '^\d{1,10}$'
    then new.fiscal_fn||':'||new.fiscal_fd||':'||new.fiscal_fp else null end;
  return new;
end $$;
create trigger receipt_identity before insert or update of fiscal_fn,fiscal_fd,fiscal_fp,receipt_key on public.receipts for each row execute function app_private.receipt_identity();
notify pgrst,'reload schema';

-- Draft writes cannot spoof completed imports or alter the idempotency result.
drop policy if exists receipts_own on public.receipts;
create policy receipts_read_own on public.receipts for select to authenticated using(user_id=(select auth.uid()));
create policy receipts_insert_draft on public.receipts for insert to authenticated with check(user_id=(select auth.uid()) and status='draft' and import_request is null and import_result is null);
create policy receipts_update_draft on public.receipts for update to authenticated using(user_id=(select auth.uid()) and status='draft') with check(user_id=(select auth.uid()) and status='draft' and import_request is null and import_result is null);
create policy receipts_delete_draft on public.receipts for delete to authenticated using(user_id=(select auth.uid()) and status='draft');
drop policy if exists receipt_items_own on public.receipt_items;
create policy receipt_items_read_own on public.receipt_items for select to authenticated using(exists(select 1 from public.receipts r where r.id=receipt_id and r.user_id=(select auth.uid())));
create policy receipt_items_write_draft on public.receipt_items for all to authenticated using(exists(select 1 from public.receipts r where r.id=receipt_id and r.user_id=(select auth.uid()) and r.status='draft')) with check(exists(select 1 from public.receipts r where r.id=receipt_id and r.user_id=(select auth.uid()) and r.status='draft'));

create or replace function public.create_receipt_draft(p_id uuid,p_receipt jsonb) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_receipt public.receipts%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.receipts(id,user_id,store,source,purchased_at,total_amount,fiscal_fn,fiscal_fd,fiscal_fp,status)
  values(p_id,auth.uid(),p_receipt->>'store',p_receipt->>'source',nullif(p_receipt->>'purchased_at','')::timestamptz,
    nullif(p_receipt->>'total_amount','')::numeric,nullif(p_receipt->>'fiscal_fn',''),nullif(p_receipt->>'fiscal_fd',''),nullif(p_receipt->>'fiscal_fp',''),'draft')
  on conflict(id) do nothing;
  select * into v_receipt from public.receipts where id=p_id and user_id=auth.uid();
  if not found then raise exception 'Receipt not found'; end if;
  return to_jsonb(v_receipt);
end $$;
revoke all on function public.create_receipt_draft(uuid,jsonb) from public,anon;
grant execute on function public.create_receipt_draft(uuid,jsonb) to authenticated;
