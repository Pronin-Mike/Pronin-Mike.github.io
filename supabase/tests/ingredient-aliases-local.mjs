// Initialize ONLY a fresh, isolated codex-ingredient-aliases-postgres container.
// docker run --name codex-ingredient-aliases-postgres -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:14.5-alpine
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const scaffold = `
create table public.sections(id text primary key);
insert into public.sections values('lunch');
alter table public.dishes add column title text,add column section_id text;
create table public.dish_ingredients(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id),name text,amount numeric(10,2),unit text,sort_order int);
alter table public.fridge_items alter column amount type numeric(10,2);
create table public.cook_log(id uuid primary key default gen_random_uuid(),dish_id uuid references public.dishes(id),cooked_at timestamptz default now());
create function public.cook_dish(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
grant select on public.dishes,public.dish_ingredients,public.fridge_items,public.cook_log to authenticated;
insert into auth.users values('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
`;
const setup = read('receipt-bootstrap.sql') + scaffold
  + read('../migrations/20261126172000_safe_cook_dish_idempotency.sql')
  + read('../migrations/20261128093104_actual_cooking_usage.sql')
  + read('../migrations/20261128093304_cooking_quantity_precision.sql')
  + read('../migrations/20261128093844_cooking_usage_index_guard.sql');
const input = (process.argv.includes('--existing') ? '' : setup)
  + read('../migrations/20261201134951_ingredient_name_aliases.sql')
  + read('../migrations/20261201140601_cooking_product_selection.sql')
  + read('ingredient-name-aliases.sql')
  + read('cooking-product-selection.sql')
  + read('cooking-usage.sql') + read('cooking-write-failure.sql');
const result = spawnSync('docker', ['exec','-i','codex-ingredient-aliases-postgres','psql','-U','postgres','-v','ON_ERROR_STOP=1'], { input, encoding: 'utf8' });
process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');
if (result.error) throw result.error;
if (result.status) process.exit(result.status);

