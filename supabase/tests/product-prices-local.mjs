// Uses ONLY the isolated codex-ingredient-aliases-postgres container.
// Creates a fresh database for this run and removes it afterwards.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const container = 'codex-ingredient-aliases-postgres';
const database = 'codex_prices_' + Date.now();
function psql(args, input) {
  const result = spawnSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', ...args], { input, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}
const scaffold = `
create table public.sections(id text primary key);
insert into public.sections values('lunch');
alter table public.dishes add column title text,add column section_id text;
create table public.dish_ingredients(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id),name text,amount numeric,unit text,sort_order int);
create table public.cook_log(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id),cooked_at timestamptz default now());
insert into auth.users values('00000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
`;
const aliases = read('../migrations/20261201140601_cooking_product_selection.sql').split('create or replace function public.cook_dish(')[0];
const seed = `
select public.mutate_fridge_item(null,'мука пшеничная',1000,'г',null,100,'create');
select public.mutate_fridge_item(null,'мука',500,'г',null,100,'create');
select public.mutate_fridge_item(null,'рис',400,'г',null,100,'create');
select public.delete_fridge_item((select id from public.fridge_items where name='рис'));
-- Imported legacy stock has no known purchase event.
insert into public.fridge_items(name,unit,amount,total_cost,priced_amount) values('соль','г',1000,30,1000);
`;
psql(['-c', 'create database ' + database]);
try {
  const input = read('receipt-bootstrap.sql') + scaffold
    + read('../migrations/20261019123551_product_cost_accounting.sql')
    + read('../migrations/20261127114104_receipt_import_v2.sql') + aliases + seed
    + read('../migrations/20261202154439_product_last_prices.sql')
    + read('product-last-prices.sql');
  psql(['-d', database], input);
  process.stdout.write('Product price persistence checks passed\n');
} finally {
  psql(['-c', 'drop database ' + database]);
}
