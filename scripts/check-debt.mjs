import assert from 'node:assert/strict';
import fs from 'node:fs';

import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {extract,needsReview,findReport,hash} from './debt-feeds.mjs';
const sample={currency:'US DOLLAR',ratedate:'2026-12-10',centralrate:100,buyingrate:99,sellingrate:101};
const read=rows=>extract('cbn',JSON.stringify(rows),'2026-12-14');
assert.equal(read([sample]).rate,100);
for(const change of [{ratedate:'2026-01-01'},{ratedate:'2026-12-15'},{centralrate:105},{buyingrate:-1}])assert.throws(()=>read([{...sample,...change}]));
assert.throws(()=>read([sample,{...sample,centralrate:100.1}]));
assert.equal(needsReview('cbn',read([sample]),{date:'2026-12-11',rate:111}),true);
const imf=JSON.parse(fs.readFileSync('debt/monitor.json')).feeds.imf.data;
assert.equal(needsReview('imf',imf,imf),false);
const changed=structuredClone(imf);
changed.NGA[2025]++;
assert.ok(needsReview('imf',imf,changed));
assert.throws(()=>extract('imf','{}','2026-12-14'));
assert.equal(await findReport('stock','<a href="https://example.org/10-debt/file">bad</a>'),undefined);
assert.equal(await findReport('stock','<a href="/10-debt/file">report</a>'),'https://www.dmo.gov.ng/10-debt/file');

// Exercise the actual command against a disposable copy. No production writes.
fs.mkdirSync('.render-preview',{recursive:true});
const work=fs.mkdtempSync(path.resolve('.render-preview/debt-check-'));
const dir=path.join(work,'web','debt'), vault=path.join(work,'private');
const scripts=path.join(work,'web','scripts');
for(const p of [dir,vault,scripts])fs.mkdirSync(p,{recursive:true});
for(const f of ['debt-feeds.mjs','debt-update.mjs'])fs.copyFileSync('scripts/'+f,path.join(scripts,f));
fs.copyFileSync('debt/data.json',path.join(dir,'data.json'));
const file=path.join(vault,'state.json');
const save=s=>fs.writeFileSync(file,JSON.stringify(s));
const load=()=>JSON.parse(fs.readFileSync(file));
const run=(...args)=>spawnSync(process.execPath,[path.join(scripts,'debt-update.mjs'),...args],{env:{...process.env,DEBT_STATE:vault,DEBT_SUPABASE_URL:''},encoding:'utf8'});
try{
  const initial={feeds:{stock:{discovered:'https://www.dmo.gov.ng/10-debt/file'}},reviews:[],changes:[],observations:[]};
  save(initial);
  const pdf=path.join(work,'test.pdf');
  fs.writeFileSync(pdf,'%PDF-test fixture');
  const id=hash(fs.readFileSync(pdf));
  for(let i=0;i<2;i++)assert.equal(run('import','stock',pdf).status,0);
  assert.equal(load().reviews.length,1);
  assert.equal(run('approve','stock','unknown').status,1);
  const rows=path.join(work,'rows.json');
  fs.writeFileSync(rows,'[{}]');
  assert.equal(run('approve','stock',id,rows).status,1);
  assert.equal(load().observations.length,0);
  fs.writeFileSync(rows,JSON.stringify([{year:2025,page:1,measure:'Test',value:0,unit:'%',scope:'Test',method:'Test',status:'actual'}]));
  assert.equal(run('approve','stock',id,rows).status,0);
  assert.equal(load().observations[0].value,0);
  assert.equal(load().reviews.length,0);
  assert.equal(run('approve','stock',id,rows).status,1);
  save(initial);
  assert.equal(run('import','stock',pdf).status,0);
  assert.equal(run('reject','stock',id).status,0);
  assert.equal(load().observations.length,0);
  assert.equal(load().reviews.length,0);
  const mock=path.join(work,'mock.mjs');
  fs.writeFileSync(mock,`import assert from 'node:assert/strict';
    globalThis.fetch=async (url,{headers,body})=>{
      assert.equal(url.hostname,'example.supabase.co');
      assert.equal(headers.apikey,'sb_secret_test');
      assert.equal(headers.Authorization,undefined);
      assert.equal(headers.Prefer,'resolution=ignore-duplicates');
      assert.equal(JSON.parse(body).digest.length,64);
      return {ok:true,status:201};
    };`);
  save(initial);
  const result=spawnSync(process.execPath,['--import',pathToFileURL(mock).href,path.join(scripts,'debt-update.mjs'),'import','stock',pdf],{env:{...process.env,DEBT_STATE:vault,DEBT_SUPABASE_URL:'https://example.supabase.co',DEBT_SUPABASE_KEY:'sb_secret_test'},encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/Supabase archive confirmed/);
  console.log('PASS: mock Supabase archive');
  console.log('PASS: rates, revisions, origin checks, duplicate imports, approval, invalid evidence, rejection');
}finally{
  fs.rmSync(work,{recursive:true,force:true});
}
