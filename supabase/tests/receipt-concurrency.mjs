import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const container = process.argv[2];
if (!container?.startsWith('codex-receipt-')) throw new Error('Only isolated codex-receipt-* containers allowed');
function sql(input) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['exec','-i',container,'psql','-U','postgres','-d','receipt_v2','-v','ON_ERROR_STOP=1','-At']);
    let output = ''; let errors = '';
    child.stdout.on('data', chunk => output += chunk); child.stderr.on('data', chunk => errors += chunk);
    child.on('error',reject); child.on('close', code => code ? reject(new Error(errors)) : resolve(output.trim())); child.stdin.end(input);
  });
}
const user = '00000000-0000-4000-8000-000000000010';
const receipt = '10000000-0000-4000-8000-000000000010';
const claims = `select set_config('request.jwt.claim.sub','${user}',false);`;
await sql(`insert into auth.users(id) values('${user}'); insert into receipts(id,user_id,source) values('${receipt}','${user}','text');`);
const request = `${claims}select import_receipt('${receipt}','[{"line_number":1,"raw_name":"Concurrency milk","normalized_name":"Concurrency milk","fridge_amount":930,"fridge_unit":"мл","total_price":90,"include_in_fridge":true,"match_status":"manual","totals_reviewed":true}]');`;
const responses = await Promise.all([sql('begin;'+request+'select pg_sleep(0.2);commit;'), sql(request)]);
assert.ok(responses.every(value => value.includes('"success": true')));
assert.equal(await sql("select amount||'|'||total_cost||'|'||(select count(*) from product_movements where product_name='Concurrency milk') from fridge_items where name='Concurrency milk'"), '930|90.0000|1');
console.log('PASS: concurrent tabs import once and both return success');
await sql(`insert into receipts(id,user_id,source) values('10000000-0000-4000-8000-000000000011','${user}','text'),('10000000-0000-4000-8000-000000000012','${user}','text');`);
await Promise.all(['11','12'].map(suffix => sql(request.replace(receipt,'10000000-0000-4000-8000-0000000000'+suffix))));
assert.equal(await sql("select amount from fridge_items where name='Concurrency milk'"), '2790');
console.log('PASS: different receipts concurrently replenish the same product without lost updates');
