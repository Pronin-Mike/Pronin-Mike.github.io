-- Hosted-safe smoke check: all recipe writes are rolled back. No storage.objects writes.
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users order by id limit 1),true);
set local role authenticated;
do $$
declare d uuid:=gen_random_uuid(); path text; rejected boolean:=false;
begin
  insert into public.dishes(id,title,section_id)
  values(d,'__photo_verification',(select id from public.sections order by id limit 1));
  path:=auth.uid()::text||'/'||d::text||'/'||gen_random_uuid()::text||'.jpg';
  update public.dishes set image_path=path where id=d;
  if not exists(select 1 from public.dishes_full where id=d and image_path=path) then
    raise exception 'Photo reference missing from recipe view';
  end if;
  begin
    update public.dishes set image_path=auth.uid()::text||'/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text||'.jpg' where id=d;
  exception when check_violation then rejected:=true;
  end;
  if not rejected then raise exception 'Cross-recipe photo reference accepted'; end if;
  update public.dishes set image_path=null where id=d;
  if exists(select 1 from public.dishes_full where id=d and image_path is not null) then
    raise exception 'Photo removal not reflected';
  end if;
end $$;
reset role;
rollback;
select 'PASS: authenticated photo save/read/removal, cross-recipe path rejected; all writes rolled back' verification;
