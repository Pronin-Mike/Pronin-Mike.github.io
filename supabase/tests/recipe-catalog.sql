-- These checks run in an isolated database, never on production.
grant select on dishes_full to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select count(*) from dishes_full;
insert into dishes(title,section_id,steps) values('Тест старого клиента','lunch','{}');
do $$begin
 if not exists(select from dishes where title='Тест старого клиента' and meal_ids=array['lunch'] and cardinality(dish_types)>0) then raise exception 'Legacy fallback failed';end if;
 begin insert into dishes(title,section_id,meal_ids,dish_types) values('Invalid','lunch','{}',array['Суп']);raise exception 'Empty meals accepted';exception when check_violation then null;end;
 begin insert into dishes(title,section_id,meal_ids,dish_types) values('Invalid','lunch',array['lunch'],array['Быстрое']);raise exception 'Invalid type accepted';exception when check_violation then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select count(*) from dishes_full;
reset role;
-- Anonymous role must not read the view, including aggregate ingredients.
set role anon;
do $$begin begin perform count(*) from dishes_full;raise exception 'Anonymous read accepted';exception when insufficient_privilege then null;end;end$$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.restore_backup('[]','[{"title":"Категории roundtrip","section_id":"lunch","meal_ids":["lunch","dinner"],"dish_types":["Суп","Основное блюдо"],"image_path":"owner/recipe/photo.jpg","ingredients":[],"steps":[]}]');
do $$begin
 if not exists(select from dishes where title='Категории roundtrip' and meal_ids=array['lunch','dinner'] and dish_types=array['Суп','Основное блюдо'] and image_path='owner/recipe/photo.jpg') then raise exception 'Restore lost fields';end if;
end$$;
select public.restore_backup('[]','[{"title":"Старый бэкап","section_id":"breakfast","ingredients":[],"steps":[]}]');
do $$begin if not exists(select from dishes where title='Старый бэкап' and cardinality(meal_ids)>0 and cardinality(dish_types)>0) then raise exception 'Legacy restore failed';end if;end$$;
