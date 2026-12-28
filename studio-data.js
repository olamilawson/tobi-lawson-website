export function compare(row,rows){
  const others=rows.filter(b=>b.publisher!==row.publisher && b.digest!==row.digest &&
    ['ready','accepted','published'].includes(b.status) && ['feed','starts','period','coverage','unit'].every(k=>b[k]===row[k]));
  if(!others.length)return 'No comparable source';
  const shared=others.some(b=>[row.publisher,b.publisher].sort().join(',')==='DMO,NBS');
  const conflict=others.some(b=>Number(b.amount)!==Number(row.amount));
  return (conflict?'Discrepancy':shared?'Same source · matching figures':'Exact match')+' · '+others.map(b=>b.publisher+' '+Number(b.amount).toLocaleString('en',{maximumFractionDigits:12})).join(', ');
}
export function summarize(rows){
  const totals={},pages=new Map(),days=new Map(),links=new Map(),sources=new Map();
  function add(map,k,n){map.set(k,(map.get(k)||0)+n)}
  for(const {page,metric,target,hits,day} of rows){
    const n=Number(hits);
    totals[metric]=(totals[metric]||0)+n;
    if(!pages.has(page))pages.set(page,{});
    const entry=pages.get(page);
    entry[metric]=(entry[metric]||0)+n;
    if(metric==='view')add(days,day,n);
    if(metric==='referral')add(sources,target,n);
    if(['click','outbound','download'].includes(metric))add(links,page+' → '+target,n);
  }
  return {totals,pages,days,links,sources};
}
