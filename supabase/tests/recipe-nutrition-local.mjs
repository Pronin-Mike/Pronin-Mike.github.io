// Run only against the dedicated local container, never a hosted database.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const container='codex-recipe-catalog-postgres';
const database='nutrition_'+Date.now();
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8').replace(/^\uFEFF/,'');
function sql(query,db=database){const r=spawnSync('docker',['exec','-i',container,'psql','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At'],{input:query,encoding:'utf8',maxBuffer:10e6});if(r.status)throw Error(r.stderr||r.stdout);return r.stdout;}
const rows=JSON.parse(read('../../docs/recipe-calorie-update.json'));
let source;
try {source=JSON.parse(read('../../.tmp-build/calories-before.json')).recipes;}catch{source=rows.map(r=>({id:r.id,title:r.title,calories:r.beforeCalories,meal_ids:r.beforeMeals,dish_types:r.beforeMeals.join()!==r.mealIds.join()?['Суп']:['Основное блюдо'],ingredients:r.parts,steps:[],notes:''}));}
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
sql('create database '+database,'postgres');
try {
 sql(`do $$begin if not exists(select from pg_roles where rolname='anon')then create role anon;create role authenticated;end if;end$$;
 create schema app_private;
 create table dishes(id uuid primary key,title text,calories numeric,meal_ids text[] check(cardinality(meal_ids)>0),dish_types text[],notes text,steps text[],created_at timestamptz default now(),updated_at timestamptz default now(),image_path text);
 create table dish_ingredients(id uuid primary key default gen_random_uuid(),dish_id uuid references dishes,name text,amount numeric,unit text,sort_order int);
 create table cook_log(id uuid primary key default gen_random_uuid(),dish_id uuid references dishes);
 create table fridge_items(id uuid primary key default gen_random_uuid(),name text,amount numeric);
 create function touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;
 create trigger dishes_touch before update on dishes for each row execute function touch_updated_at();
 `);
 const dishes=source.map(({ingredients,...r})=>r);
 const ingredients=source.flatMap(r=>(r.ingredients??[]).map((i,n)=>({...i,dish_id:r.id,id:crypto.randomUUID(),sort_order:n})));
 sql(`insert into dishes select * from jsonb_populate_recordset(null::dishes,${literal(dishes)});
 insert into dish_ingredients select * from jsonb_populate_recordset(null::dish_ingredients,${literal(ingredients)});
 insert into cook_log(dish_id) select (select id from dishes limit 1) from generate_series(1,29);
 insert into fridge_items(name,amount) select 'Sentinel stock',n from generate_series(1,53) n;`);
 sql('begin;'+read('../migrations/20261203073000_fill_recipe_calories_and_lunch_soups.sql')+'commit;');
 const after=JSON.parse(sql(`select json_agg(json_build_object('id',id,'calories',calories,'meals',meal_ids)) from dishes;`));
 for(const row of rows){const actual=after.find(r=>r.id===row.id);if(!actual||actual.calories!==row.calories||actual.meals.join()!==row.mealIds.join())throw Error('Incorrect result for '+row.title);}
 const report=JSON.parse(sql(`select json_build_object('recipes',(select count(*) from dishes),'missing',(select count(*) from dishes where calories is null),'soupsAtDinner',(select count(*) from dishes where 'Суп'=any(dish_types) and 'dinner'=any(meal_ids)),'ingredients',(select count(*) from dish_ingredients),'logs',(select count(*) from cook_log),'fridge',(select count(*) from fridge_items));`));
 if(report.recipes!==source.length||report.missing||report.soupsAtDinner||report.ingredients!==ingredients.length||report.logs!==29||report.fridge!==53)throw Error('Integrity check failed');
 console.log('Nutrition and soup migration passed:',report);
}finally{sql('drop database '+database,'postgres');}
