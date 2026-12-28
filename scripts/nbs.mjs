import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const exec=promisify(execFile);
const catalog='https://microdata.nigerianstat.gov.ng/index.php/catalog/172/';
export function latest(html){
  const links=[...html.matchAll(/href="https:\/\/microdata\.nigerianstat\.gov\.ng\/index\.php\/catalog\/172\/download\/(\d+)"/g)];
  if(!links.length)throw Error('NBS catalog format changed');
  return catalog+'download/'+links[0][1];
}
export function stock(text,q,year){
  const clean=text.replace(/\s+/g,' ');
  const found=clean.match(/public debt stock.{0,130}?stood at\s*₦\s*([\d,]+\.\d+)\s*trillion.{0,55}?\bin Q([1-4])\s*(20\d\d)/i);
  if(!found||found[2]!==q||found[3]!==year||!/Debt Management Office/i.test(clean))throw Error('Review NBS methodology and period manually');
  const amount=Number(found[1].replaceAll(',',''));
  if(!Number.isFinite(amount)||amount<=0)throw Error('Invalid amount');
  const period=new Date(Date.UTC(+year,3*Number(q),0)).toISOString().slice(0,10);
  return {feed:'stock',publisher:'NBS',starts:period,period,amount,coverage:'Federal and states',unit:'NGN trillion',page:3};
}
async function download(url){
  const {stdout}=await exec('curl',['-q','-fsS','--proto','=https','--max-time','60','--max-filesize','25000000',url],{encoding:'buffer',timeout:65000,maxBuffer:25000000});
  return stdout;
}
export async function collectNbs(request){
  const citation=latest((await download(catalog+'related-materials')).toString());
  const folder=await mkdtemp(join(tmpdir(),'nbs-'));
  try{
    const archive=join(folder,'quarter.zip');
    await writeFile(archive,await download(citation));
    await exec('clamscan',['--no-summary','--alert-exceeds-max=yes',archive],{timeout:120000});
    const listing=await exec('unzip',['-Z1',archive]);
    const files=listing.stdout.trim().split(/\r?\n/).filter(name=>/^Debt_Q[1-4]_20\d\d\.pdf$/i.test(name));
    if(!files.length||files.length>4)throw Error('Unexpected NBS archive');
    for(const name of files){
      const [,q,year]=name.match(/Q([1-4])_(20\d\d)/i);
      const {stdout:bytes}=await exec('unzip',['-p',archive,name],{encoding:'buffer',timeout:15000,maxBuffer:12582912});
      if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Invalid NBS document');
      const digest=createHash('sha256').update(bytes).digest('hex');
      const existing=await (await request('/rest/v1/debt_inbox?select=id&publisher=eq.NBS&digest=eq.'+digest)).json();
      if(existing.length)continue;
      const file=join(folder,name);
      await writeFile(file,bytes);
      await exec('clamscan',['--no-summary','--alert-exceeds-max=yes',file],{timeout:120000});
      const {stdout}=await exec('pdftotext',['-layout','-f','3','-l','4',file,'-'],{timeout:20000});
      const row={...stock(stdout,q,year),citation,digest,id:randomUUID()};
      await request('/storage/v1/object/debt-inbox/'+row.id+'.pdf',bytes,'POST');
      await request('/rest/v1/debt_inbox',row,'POST');
      console.log('NBS stock queued',row.period);
    }
  }finally{await rm(folder,{recursive:true,force:true})}
}
