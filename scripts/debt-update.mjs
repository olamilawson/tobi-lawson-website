import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {feeds,check,extract,findReport,hash,needsReview} from './debt-feeds.mjs';

const exec=promisify(execFile);
// Keep the archive key out of downloader and PDF extraction subprocesses.
const archiveKey=process.env.DEBT_SUPABASE_KEY;
delete process.env.DEBT_SUPABASE_KEY;
const dir=fileURLToPath(new URL('../debt/',import.meta.url));
const vault=path.resolve(process.env.DEBT_STATE || path.join(os.homedir(),'.tobi-debt'));
check(vault!==path.dirname(dir) && !vault.startsWith(path.dirname(dir)+path.sep),'Keep private sources outside the web root');
const live=path.join(dir,'live');
const today=new Date().toISOString().slice(0,10);
const stateFile=path.join(vault,'state.json');
const seed=path.join(dir,'monitor.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const write=(p,body,mode=0o600)=>{
  const temp=p+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,body,{flag:'wx',mode});
  fs.chmodSync(temp,mode);
  fs.renameSync(temp,p);
};
fs.mkdirSync(vault,{recursive:true,mode:0o700});
fs.mkdirSync(live,{recursive:true,mode:0o755});
const lock=path.join(vault,'running');
if(fs.existsSync(lock)){
  const owner=Number(fs.readFileSync(lock,'utf8'));
  if(Number.isSafeInteger(owner) && owner>0){
    try{process.kill(owner,0)}catch(e){if(e.code==='ESRCH')fs.unlinkSync(lock)}
  }
}
fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
process.on('exit',()=>fs.rmSync(lock,{force:true}));
const state=fs.existsSync(stateFile)?read(stateFile):{feeds:{},changes:[],reviews:[],observations:[]};
if(!fs.existsSync(stateFile) && fs.existsSync(seed)){
  const initial=read(seed);
  for(const key of ['imf','cbn']) if(initial.feeds[key]?.data) state.feeds[key]={...initial.feeds[key],failed:true};
  state.changes=initial.changes.filter(c=>['imf','cbn'].includes(c.key));
}
const archive=body=>{
  const id=hash(body), file=path.join(vault,id);
  if(!fs.existsSync(file))write(file,body);
  return id;
};
async function get(url){
  const {stdout}=await exec('curl',['-q','-fsS','--proto','=https','--max-time','55','--retry','1','--max-filesize','96000000',url],{encoding:'buffer',maxBuffer:96000000,timeout:120000});
  check(stdout.length,'Empty response');
  archive(stdout);
  return stdout;
}
function record(key,event,id,detail={}){
  state.changes.unshift({key,date:today,event,id,...detail});
}
function publish(key,entry,event){
  const previous=state.feeds[key];
  const detail={};
  if(key==='cbn') Object.assign(detail,{rate:entry.data.rate,from:previous?.data?.rate});
  if(key==='imf' && previous?.data) {
    detail.revisions=[];
    for(const [country,years] of Object.entries(entry.data)){
      const old=previous.data[country];
      for(const year of new Set([...Object.keys(old),...Object.keys(years)])){
        if(old[year]!==years[year]) detail.revisions.push({country,year,from:old[year],to:years[year]});
      }
    }
  }
  state.feeds[key]=entry;
  record(key,event,entry.id,detail);
}
async function collect(key,manual){
  const [days,url]=feeds[key], old=state.feeds[key];
  if(!manual && !process.argv.includes('--force') && old?.checked && !old.failed && Date.parse(today)-Date.parse(old.checked)<days*86400000)return;
  const body=manual?null:await get(url);
  const structured=['imf','cbn'].includes(key);
  const source=manual?old?.discovered:structured?url:await findReport(key,body,get);
  check(source,'No matching report');
  if(!structured) state.feeds[key]={...old,key,listing:url,discovered:source};
  const original=manual?fs.readFileSync(manual):structured?body:await get(source);
  if(!structured)check(original.subarray(0,5).toString()==='%PDF-','Expected PDF');
  const id=archive(original);
  if(state.rejected?.[key]===id){
    state.feeds[key]={...old,key,checked:today,failed:false,listing:url};
    return;
  }
  const data=structured?extract(key,original,today):null;
  const item={key,source,id,checked:today,data,listing:url,manual:Boolean(manual)};
  const same=old?.id===id || (structured && JSON.stringify(old?.data)===JSON.stringify(data));
  const base=read(path.join(dir,'data.json'));
  if(!structured && key==='bank' && source===base.sourceUrl && base.sourceSha256!==id)console.warn('World Bank source hash differs from pinned edition');
  if(same || (!manual && key==='bank' && id===base.sourceSha256)){
    if(structured)state.reviews=state.reviews.filter(r=>r.key!==key);
    if(!same)publish(key,item,'Matched archived edition');
    else state.feeds[key]=item;
  } else if(!structured || needsReview(key,old?.data,data) || state.reviews.some(r=>r.key===key && structured)){
    // Only the most recent structured candidate can replace the entire series.
    if(structured)state.reviews=state.reviews.filter(r=>r.key!==key || r.id===id);
    if(!state.reviews.some(r=>r.id===id && r.key===key)){
      if(!structured){
        try{
          const {stdout}=await exec('pdftotext',['-layout',path.join(vault,id),'-'],{maxBuffer:16000000});
          const lines=stdout.split('\f').flatMap((page,i)=>page.split('\n').filter(l=>/revenue|debt service|principal|interest|total public debt/i.test(l) && /\d/.test(l)).map(text=>({page:i+1,text:text.trim()})));
          write(path.join(vault,id+'.lines.json'),JSON.stringify(lines,null,2));
        }catch{console.warn(key,'Inspect PDF manually. Text extraction unavailable.');}
      }
      state.reviews.push(item);
      record(key,'Awaiting review',id);
    }
    state.feeds[key]={...old,key,checked:today,failed:false,listing:url};
  } else publish(key,item,'Validated update');
  console.log(key,source,id.slice(0,12));
}
const [command='refresh',key,id,file]=process.argv.slice(2);
if(command==='import'){
  check(['stock','external','domestic','budget','bank'].includes(key) && fs.statSync(id).size<96000000,'Expected a local PDF for a discovered report');
  await collect(key,id);
}else if(command==='review'){
  console.log(JSON.stringify(state.reviews,null,2));
} else if(command==='approve' || command==='reject'){
  const r=state.reviews.find(x=>x.key===key && x.id===id);
  check(r && hash(fs.readFileSync(path.join(vault,id)))===id,'Unknown or changed candidate');
  if(command==='approve'){
    if(r.data)extract(key,fs.readFileSync(path.join(vault,id)),today);
    if(!r.data){
      const rows=read(file);
      check(Array.isArray(rows) && rows.length,'Supply reviewed observations');
      const unique=new Set();
      for(const row of rows){
        const {year,page,measure,unit,value,scope,status,method}=row;
        check(Number.isInteger(year) && year>=1960 && year<=+today.slice(0,4)+10 && Number.isInteger(page) && page>0 && Number.isFinite(value) && value>=0,'Invalid observation');
        check([measure,unit,scope,method].every(s=>typeof s==='string' && s.trim() && s.length<=400) && ['actual','estimate','projection','approximation'].includes(status),'Missing evidence');
        const identity=JSON.stringify([year,measure,unit,scope,status]);
        check(!unique.has(identity),'Duplicate or conflicting observations');
        unique.add(identity);
        if(measure==='Total debt service / revenue'){
          check(key==='bank' && unit==='%' && scope==='Consolidated government','Incompatible denominator or coverage');
          check(status!=='actual' || year<+today.slice(0,4),'Full year is incomplete');
        }
        state.observations.unshift({year,page,measure,unit,value,scope,status,method,key,id,source:r.source,approved:today});
      }
    }
    publish(key,r,'Approved after review');
  }else{
    state.rejected??={};
    state.rejected[key]=id;
    record(key,'Rejected',id);
  }
  state.reviews=state.reviews.filter(x=>x!==r);
} else if(command==='refresh'){
  await Promise.all(Object.keys(feeds).map(async key=>{
    try{await collect(key);}
    catch(err){
      console.error(key,err.message);
      state.feeds[key]={...state.feeds[key],key,listing:feeds[key][1],failed:true,attempt:today};
      process.exitCode=1;
    }
  }));
}else throw Error('Expected refresh, review, approve or reject');
if(command!=='review'){
  write(stateFile,JSON.stringify(state));
  const output=JSON.stringify({...state,reviews:state.reviews.map(({key,id,source,checked,manual})=>({key,id,source,checked,manual})),changes:state.changes.slice(0,120)});
  write(path.join(live,'monitor.json'),output,0o644);
  if(process.env.DEBT_SUPABASE_URL){
    const target=new URL('/rest/v1/debt_snapshots?on_conflict=digest',process.env.DEBT_SUPABASE_URL);
    check(target.protocol==='https:' && target.hostname.endsWith('.supabase.co') && archiveKey,'Invalid Supabase configuration');
    const headers={apikey:archiveKey,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates'};
    if(!archiveKey.startsWith('sb_secret_')) headers.Authorization='Bearer '+archiveKey;
    const result=await fetch(target,{method:'POST',headers,redirect:'error',body:JSON.stringify({digest:hash(output),snapshot:JSON.parse(output)}),signal:AbortSignal.timeout(15000)});
    check(result.ok,'Supabase archive failed: '+result.status);
    console.log('Supabase archive confirmed',hash(output).slice(0,12));
  }
}
