import {parseHTML} from 'linkedom';
import {createHash} from 'node:crypto';
export const hash = body => createHash('sha256').update(body).digest('hex');
export const countries = ['NGA','GHA','KEN','EGY','IDN'];
const dmo='https://www.dmo.gov.ng/debt-profile/';
export const feeds={
  imf:[30,'https://www.imf.org/external/datamapper/api/v1/GGXWDG_NGDP/NGA/GHA/KEN/EGY/IDN'],
  cbn:[1,'https://www.cbn.gov.ng/api/GetAllExchangeRates'],
  bank:[7,'https://search.worldbank.org/api/v3/wds?format=json&qterm=Nigeria%20Development%20Update&rows=25&fl=docdt,display_title,pdfurl&srt=docdt&order=desc'],
  stock:[7,dmo+'total-public-debt'],
  domestic:[7,dmo+'domestic-debts/domestic-debt-service'],
  external:[7,dmo+'external-debts/debt-service'],
  budget:[7,'https://budgetoffice.gov.ng/index.php/resources/internal-resources/reports/quarterly-budget-implementation']
};
export function check(ok,message) { if(!ok) throw Error(message); }
export function extract(key,raw,today){
  const data=JSON.parse(raw);
  if(key==='cbn'){
    const rows=data.filter(x=>x.currency==='US DOLLAR').sort((a,b)=>b.ratedate.localeCompare(a.ratedate));
    const row=rows[0];
    check(row && /^\d{4}-\d\d-\d\d$/.test(row.ratedate) && Number.isFinite(Date.parse(row.ratedate)) && new Date(row.ratedate).toISOString().slice(0,10)===row.ratedate && row.ratedate<=today && Date.parse(today)-Date.parse(row.ratedate)<=10*86400000,'Missing or stale USD rate');
    const rate=Number(row.centralrate);
    check(rate>0 && rate<1e6 && +row.buyingrate>0 && +row.buyingrate<=rate && rate<=+row.sellingrate,'Invalid spread');
    check(!rows.some(r=>r.ratedate===row.ratedate && +r.centralrate!==rate),'Conflicting daily rates');
    return {date:row.ratedate,rate};
  }
  const series=data.values?.GGXWDG_NGDP;
  const out={};
  for(const code of countries){
    const pairs=Object.entries(series?.[code]||{});
    check(pairs.length>=10 && pairs.some(([year])=>+year>=+today.slice(0,4)-1),'Incomplete IMF series '+code);
    for(const [year,v] of pairs) check(/^\d{4}$/.test(year) && +year>=1900 && +year<=+today.slice(0,4)+15 && Number.isFinite(v) && v>=0 && v<1000,'Invalid debt observation');
    out[code]=Object.fromEntries(pairs);
  }
  return out;
}
export function needsReview(key,old,next){
  if(!old)return false;
  if(key==='cbn') return next.date<old.date || (next.date===old.date && next.rate!==old.rate) || Math.abs(next.rate/old.rate-1)>.1;
  return countries.some(code=>{
    const last=Math.max(...Object.keys(old[code]));
    return Object.entries(old[code]).some(([y,v])=>next[code][y]!==v)
      || Object.entries(next[code]).some(([y,v])=>!(y in old[code]) && (+y!==last+1 || Math.abs(v-old[code][last])>15));
  });
}
function links(raw,base){
  const items=[];
  for(const a of parseHTML(raw.toString()).document.querySelectorAll('a[href]')){
    const href=a.getAttribute('href');
    if (!href.startsWith('/') && !href.startsWith('https://')) continue;
    const u=new URL(href,base);
    if(u.origin===new URL(base).origin && !u.username && !u.password)items.push(u.href);
  }
  return [...new Set(items)];
}
export async function findReport(key,raw,get){
  const base=feeds[key][1];
  if(key==='bank'){
    const doc=Object.values(JSON.parse(raw).documents).find(d=>/nigeria development update/i.test(d.display_title) && /^https:\/\/documents1?\.worldbank\.org\/curated\/en\/\d+\/pdf\/[\w-]+\.pdf$/i.test(d.pdfurl));
    return doc?.pdfurl.replace('documents.worldbank','documents1.worldbank');
  }
  const items=links(raw,base);
  if(key==='budget'){
    const list=items.filter(u=>/\/20\d\d-budget-implementation-reports?\/?$/.test(u)).sort().reverse()[0];
    check(list,'Missing quarterly archive');
    return links(await get(list),list).find(u=>/budget-implementation.*\/download$/i.test(u));
  }
  return items.find(u=>/\/\d+[-\w]*\/file$/.test(u) && /debt|servic/i.test(u));
}
