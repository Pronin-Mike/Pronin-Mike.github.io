-- Calendar bounds must not change as products age.
alter table public.fridge_items drop constraint if exists fridge_expires_at_sane;
alter table public.fridge_items add constraint fridge_expires_at_sane
  check (expires_at is null or expires_at between date '0001-01-01' and date '9999-12-31');

-- Delete precisely the locked rows whose movements were recorded.
-- This also satisfies safeupdate without disabling database protections.
create or replace function public.clear_fridge() returns integer
language plpgsql security definer
set search_path = pg_catalog, public, app_private, pg_temp
as $$
declare v_item public.fridge_items%rowtype; v_operation uuid := gen_random_uuid(); v_count integer:=0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  for v_item in select * from public.fridge_items order by id for update loop
    perform app_private.write_product_movement(v_operation,v_item.id,v_item.name,v_item.unit,'adjustment','manual',
      -v_item.amount,-v_item.total_cost,-v_item.priced_amount,0,0,0);
    delete from public.fridge_items where id=v_item.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.clear_fridge() from public, anon;
grant execute on function public.clear_fridge() to authenticated;
