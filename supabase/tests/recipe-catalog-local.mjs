// Isolated PostgreSQL 17 only; optional snapshot exercises real recipe classification.
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const container='codex-recipe-catalog-postgres';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const database='catalog_'+Date.now();
function sql(query,db=database){const r=spawnSync('docker',['exec','-i',container,'psql','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At'],{input:query,encoding:'utf8',maxBuffer:10e6});if(r.status)throw Error(r.stderr||r.stdout);return r.stdout;}
sql('create database '+database,'postgres');
try {
 const scaffold=`
 create table public.sections(id text primary key,title_ru text,sort_order int);
 insert into public.sections values('breakfast','Завтрак',1),('lunch','Обед',2),('dinner','Ужин',3);
 alter table public.dishes add column title text,add column section_id text references public.sections(id),add column notes text,add column time_min int,add column steps text[],add column calories numeric,add column image_path text,add column created_at timestamptz default now(),add column updated_at timestamptz default now();
 create function public.touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;
 create trigger dishes_touch before update on public.dishes for each row execute function public.touch_updated_at();
 create table public.dish_ingredients(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id) on delete cascade,name text,amount numeric,unit text,sort_order int);
 create table public.cook_log(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id) on delete set null,cooked_at timestamptz default now());
 alter table public.dishes enable row level security;
 alter table public.dish_ingredients enable row level security;
 create policy auth_all_dishes on public.dishes for all to authenticated using(true) with check(true);
 create policy auth_all_dish_ingredients on public.dish_ingredients for all to authenticated using(true) with check(true);
 grant select,insert,update,delete on public.dishes,public.dish_ingredients to authenticated;
 grant select on public.sections to authenticated;
 insert into auth.users values('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
 `;
 sql(read('receipt-bootstrap.sql')+scaffold);
 let snapshot;
 try {snapshot=JSON.parse(read('../../.tmp-build/recipe-catalog-before.json'));} catch {snapshot={dishes:[{id:'00000000-0000-4000-8000-000000000010',title:'Омлет',section_id:'breakfast',steps:[],notes:'',time_min:10}],dish_ingredients:[],cook_log:[]};}
 const literal=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
 for(const table of ['dishes','dish_ingredients','cook_log'])sql(`insert into public.${table} select * from jsonb_populate_recordset(null::public.${table},${literal(snapshot[table])});`);
 sql('begin;'+read('../migrations/20261203062006_recipe_catalog.sql')+'commit;');
 sql('begin;'+read('../migrations/20261203063214_recipe_category_egg_classification.sql')+'commit;');
 const report=JSON.parse(sql(`select json_agg(json_build_object('id',d.id,'title',d.title,'mealIds',d.meal_ids,'dishTypes',d.dish_types,'needsReview',a.needs_review)) from public.dishes d join app_private.recipe_category_migration a using(id);`));
 writeFileSync(new URL('../../.tmp-build/recipe-classification-report.json',import.meta.url),JSON.stringify(report,null,2));
 sql(`do $$begin
 if exists(select from dishes d join app_private.recipe_category_migration a using(id) where md5((to_jsonb(d)-'meal_ids'-'dish_types'-'updated_at')::text)<>a.content_hash) then raise exception 'Recipe content changed';end if;
 end$$;`.replace("a.content_hash", "a.content_hash"));
 sql(read('recipe-catalog.sql'));
 process.stdout.write('Catalog migration, preservation, categories, RLS and restore checks passed: '+snapshot.dishes.length+' recipes\n');
} finally {sql('drop database '+database,'postgres');}
