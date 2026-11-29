-- Shared recipe photos remain private to authenticated users, like the cookbook.
alter table public.dishes add column if not exists image_path text;
alter table public.dishes add constraint dishes_image_path_format check (
  image_path is null or (
    split_part(image_path,'/',2)=id::text
    and image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$'
  )
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('recipe-photos','recipe-photos',false,5242880,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy recipe_photos_read on storage.objects for select to authenticated using (
  bucket_id='recipe-photos' and exists(select 1 from public.dishes d where d.id::text=(storage.foldername(name))[2])
);
create policy recipe_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id='recipe-photos' and (storage.foldername(name))[1]=(select auth.uid())::text
  and storage.extension(name)='jpg'
  and exists(select 1 from public.dishes d where d.id::text=(storage.foldername(name))[2])
);
create policy recipe_photos_remove_unused on storage.objects for delete to authenticated using (
  bucket_id='recipe-photos' and (storage.foldername(name))[1]=(select auth.uid())::text
  and not exists(select 1 from public.dishes d where d.image_path=name)
);
-- Append the new column, preserving the existing view column order.
create or replace view public.dishes_full with (security_invoker=true) as
select d.id,d.title,d.section_id,d.time_min,d.steps,d.notes,
coalesce(jsonb_agg(jsonb_build_object('name',di.name,'amount',di.amount,'unit',di.unit) order by di.sort_order) filter(where di.id is not null),'[]'::jsonb) ingredients,
d.image_path
from public.dishes d left join public.dish_ingredients di on di.dish_id=d.id group by d.id;
notify pgrst,'reload schema';
