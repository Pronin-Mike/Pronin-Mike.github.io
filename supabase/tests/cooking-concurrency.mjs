// Run only against codex-fr015-postgres (isolated local fixture database).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const container = 'codex-fr015-postgres';
function sql(query) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At']);
    let out = '', err = '';
    child.stdout.on('data', data => out += data);
    child.stderr.on('data', data => err += data);
    child.on('error', reject);
    child.on('close', code => code ? reject(new Error(err)) : resolve(out.trim()));
    child.stdin.end(query);
  });
}
const dish = randomUUID(), item = randomUUID(), ingredient = randomUUID();
const owner = '00000000-0000-4000-8000-000000000001';
const name = '__FR015_concurrent_'+dish;
await sql(`insert into dishes(id,title,section_id) values('${dish}','Concurrency','lunch');
insert into dish_ingredients(id,dish_id,name,amount,unit,sort_order) values('${ingredient}','${dish}','${name}',700,'г',0);
insert into fridge_items(id,name,amount,unit,total_cost,priced_amount) values('${item}','${name}',1000,'г',400,1000);`);
const usage = JSON.stringify([{ index: 0, ingredient_id: ingredient, name, unit: 'г', recipe_amount: 700, amount: 700 }]);
const call = operation => sql(`begin; select set_config('request.jwt.claim.sub','${owner}',true);
set local role authenticated;
select public.cook_dish('${dish}','${operation}','${usage}'::jsonb);
select pg_sleep(.25); commit;`);
const operations = [randomUUID(), randomUUID()];
const responses = await Promise.all(operations.map(call));
const successCount = responses.filter(response => response.includes('"success": true')).length;
if (successCount !== 1) throw new Error('Expected exactly one success');
const remaining = await sql(`select amount||'|'||total_cost||'|'||priced_amount from fridge_items where id='${item}';`);
if (remaining.split('|').map(Number).some((value,index) => value !== [300,120,300][index])) throw new Error('Bad remaining stock: '+remaining);
const successful = operations[responses.findIndex(response => response.includes('"success": true'))];
await Promise.all([call(successful), call(successful)]);
if (await sql(`select count(*) from product_movements where operation_id='${successful}';`) !== '1') throw new Error('Concurrent retry double wrote');
console.log('PASS: concurrent actual usage checks latest stock; parallel retries do not double debit.');
// Fixtures remain only inside the disposable local container, never hosted data.
