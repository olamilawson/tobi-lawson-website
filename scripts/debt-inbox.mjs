import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const exec=promisify(execFile);
const hosts={DMO:'dmo.gov.ng',CBN:'cbn.gov.ng',NBS:'nigerianstat.gov.ng','World Bank':'worldbank.org','Budget Office':'budgetoffice.gov.ng'};
export function validCitation(row){
  try {
    const u=new URL(row.citation),host=hosts[row.publisher];
    return host && u.protocol==='https:' && !u.username && !u.password && !u.port && !u.search && !u.hash &&
      (u.hostname===host || u.hostname.endsWith('.'+host)) &&
      (row.feed!=='stock'||row.starts===row.period);
  } catch {return false}
}
export function inspect(row,text){
  const line=text.split(/\r?\n/).find(l=>
    (l.match(/(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g)||[])
      .some(v=>Number(v.replaceAll(',',''))===Number(row.amount)));
  return line ? {status:'ready',evidence:line.trim().slice(0,500)}
    : {status:'inspect',evidence:'Figure missing from the cited page. Check rounding, page number and scanned images.'};
}
async function processPdf(row,bytes){
  if(!validCitation(row)||bytes.length>12582912||bytes.subarray(0,5).toString()!=='%PDF-'||
    createHash('sha256').update(bytes).digest('hex')!==row.digest)
    return {status:'blocked',evidence:'Check publisher URL, period, PDF format and checksum.'};
  const dir=await mkdtemp(join(tmpdir(),'inbox-'));
  const file=join(dir,'document.pdf');
  try{
    await writeFile(file,bytes,{mode:0o600});
    try{
      await exec('clamscan',['--no-summary','--alert-exceeds-max=yes',file],{timeout:90000});
    }catch(e){
      if(e.code===1)return {status:'blocked',evidence:'Scanner flagged this file. Do not open.'};
      throw e;
    }
    const page=String(row.page);
    const {stdout}=await exec('pdftotext',['-layout','-f',page,'-l',page,file,'-'],{timeout:20000,maxBuffer:2000000});
    await copyFile(file,join(process.env.DEBT_STATE,row.digest));
    return inspect(row,stdout);
  }finally{await rm(dir,{recursive:true,force:true})}
}
async function run(){
  const key=process.env.DEBT_SUPABASE_KEY, base=new URL(process.env.DEBT_SUPABASE_URL);
  delete process.env.DEBT_SUPABASE_KEY;
  if(!key||base.protocol!=='https:'||!base.hostname.endsWith('.supabase.co'))throw Error('Check debt configuration');
  const headers={apikey:key};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  async function request(path,patch,method=patch?"PATCH":"GET"){
    const pdf=Buffer.isBuffer(patch);
    const res=await fetch(new URL(path,base),{redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{...headers,'Content-Type':pdf?'application/pdf':'application/json'},method,body:pdf?patch:JSON.stringify(patch)});
    if(!res.ok)throw Error('Inbox HTTP '+res.status);
    return res;
  }
  if(process.argv[2]==='nbs')return (await import('./nbs.mjs')).collectNbs(request);
  const api='/rest/v1/debt_inbox';
  const rows=await (await request(api+'?status=eq.queued&order=created_at.asc&limit=4')).json();
  for(const row of rows){
    let result;
    try{
      const file=await request('/storage/v1/object/authenticated/debt-inbox/'+row.id+'.pdf');
      result=await processPdf(row,Buffer.from(await file.arrayBuffer()));
    }catch(e){
      console.error('Document check failed',row.id,e.code||e.name);
      result={status:'retry',evidence:'Check storage, ClamAV signatures and PDF extraction on the VPS. Retry when fixed.'};
    }
    await request(api+'?status=eq.queued&id=eq.'+row.id,{...result,updated_at:new Date().toISOString()});
    console.log(row.id,result.status);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await run();
