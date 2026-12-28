import {register} from 'node:module';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {inspect,validCitation} from './debt-inbox.mjs';
import {stock,latest} from './nbs.mjs';
import {compare,summarize} from '../studio-data.js';
register('./loader.mjs',import.meta.url);
const {renderProse}=await import('/content-store.js');
const {serialize}=await import('/prose-editor.js');
const {document,Node}=parseHTML('<html><body></body></html>');
globalThis.Node=Node;
const text='@audio(https://example.org/voice.mp3)\n\n| Year | Units |\n| --- | --- |\n| 2025 | 10 |\n\n## A test\n\nx{sup:2} H{sub:2}O {mark:note} {s:no} {u:yes}\n\n@video(https://youtu.be/abcdefghijk)\n\n![Tree](/assets/tree.jpg "Caption")\n\n**P.S.** One more thing.';
document.body.innerHTML=renderProse(text);
assert.equal(serialize(document.body),text);
assert.equal(document.querySelector('sup').textContent,'2');
assert.ok(document.querySelector('iframe').src.startsWith('https://www.youtube-nocookie.com/'));
assert.doesNotMatch(renderProse('@video(https://youtube.com.fake/embed/abcdefghijk)\n\n{mark:<script>alert(1)</script>}'),/<iframe|<script>/);
const citation=latest('<a href="https://microdata.nigerianstat.gov.ng/index.php/catalog/172/download/1439">');
assert.throws(()=>latest('<a href="https://example.com">'));
const sample='public debt stock stood at ₦166.79 trillion (US$120.93 billion) in Q2 2026. Debt Management Office';
const row={...stock(sample,'2','2026'),citation,digest:'a',status:'ready'};
assert.equal(row.period,'2026-06-30');
assert.throws(()=>stock(sample,'1','2026'));
assert.throws(()=>stock(sample.replace('trillion','million'),'2','2026'));
assert.ok(validCitation(row));
assert.ok(!validCitation({...row,citation:'https://nigerianstat.gov.ng.example.com'}));
assert.equal(inspect(row,'Total 166.79').status,'ready');
assert.equal(inspect(row,'Total 1166.79').status,'inspect');
const other={...row,publisher:'DMO',digest:'b'};
assert.match(compare(row,[other]),/Same source/);
assert.match(compare(row,[{...other,amount:164}]),/Discrepancy/);
for(const diff of [{unit:'USD million'},{coverage:'States'},{feed:'external'},{period:'2025-12-31'},{digest:'a'},{status:'rejected'}])
  assert.match(compare(row,[{...other,...diff}]),/No comparable/);
const page='/writing/a',day='2026-01-01';
const stats=summarize([{page,day,metric:'view',hits:4},{page,day,metric:'read',hits:2},{page,day,metric:'outbound',target:'example.com',hits:1}]);
assert.equal(stats.days.get(day),4);
assert.equal(stats.pages.get(page).read,2);
assert.equal(stats.links.get(page+' → example.com'),1);
console.log('PASS: editor round trip, embeds, NBS checks, private evidence comparisons, readership totals');

import fs from 'node:fs';
import vm from 'node:vm';
const tracker=fs.readFileSync('reader.js','utf8').replace(/^import .*;/,'');
function simulate(opts={}){
  const events=[],handlers={};
  let tick;
  const context={
    SUPABASE_ANON_KEY:'test',SUPABASE_URL:'https://example.org',innerWidth:1200,innerHeight:500,
    navigator:opts, location:new URL('https://tobilawson.com/writing/story?private=1'),URL,
    document:{referrer:'https://example.com/private?q=1',hidden:false,addEventListener:(name,fn)=>handlers[name]=fn,
      querySelector:()=>({textContent:'Essay',getBoundingClientRect:()=>({height:1000,top:0})})},
    fetch:async(url,{body})=>events.push(JSON.parse(body)),setInterval:fn=>{tick=fn}
  };
  vm.runInNewContext(tracker,context);
  for(let i=0;i<40;i++)tick?.();
  handlers.click?.({isTrusted:true,target:{closest:()=>({href:'https://external.org/private?secret=1',hasAttribute:()=>false})}});
  return events;
}
const events=simulate();
assert.equal(events.filter(e=>e.m==='read').length,1);
assert.equal(events.filter(e=>e.m==='finish').length,0);
assert.equal(events.filter(e=>e.m==='seconds15').length,2);
assert.ok(events.some(e=>e.t==='external.org'));
assert.doesNotMatch(JSON.stringify(events),/private|secret/);
assert.deepEqual(simulate({globalPrivacyControl:true}),[]);
console.log('PASS: engagement thresholds, privacy signals and destination redaction');
