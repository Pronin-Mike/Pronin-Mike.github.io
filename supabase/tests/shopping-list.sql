begin;
insert into auth.users(id) values ('22222222-2222-4222-8222-222222222201'), ('22222222-2222-4222-8222-222222222202');
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222201',true);
select public.add_shopping_ingredients('[{"name":" Мука ","unit":"г","amount":100},{"name":"мука","unit":"г","amount":250},{"name":"Мука","unit":"шт","amount":1}]');
do $$ begin
 if (select count(*) from public.shopping_list_items) <> 2 then raise exception 'merge failed'; end if;
 if (select amount from public.shopping_list_items where unit='г') <> 350 then raise exception 'sum failed'; end if;
end $$;
update public.shopping_list_items set bought=true where unit='г';
select public.add_shopping_ingredients('[{"name":"мука","unit":"г","amount":50}]');
do $$ begin
 if (select count(*) from public.shopping_list_items) <> 3 then raise exception 'purchased separation failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222202',true);
do $$ begin
 if exists(select 1 from public.shopping_list_items) then raise exception 'RLS read failed'; end if;
 update public.shopping_list_items set bought=true;
 if found then raise exception 'RLS update failed'; end if;
 delete from public.shopping_list_items;
 if found then raise exception 'RLS delete failed'; end if;
 begin
  insert into public.shopping_list_items(user_id,name,unit,amount) values('22222222-2222-4222-8222-222222222201','Other','г',1);
  raise exception 'RLS insert failed';
 exception when insufficient_privilege then null;
 end;
end $$;
select 'shopping tests passed' as result;
rollback;
