const el=id=>document.getElementById(id);
const names={NGA:'Nigeria',GHA:'Ghana',KEN:'Kenya',EGY:'Egypt',IDN:'Indonesia'};
const labels={imf:'IMF · Government debt',cbn:'CBN · US dollar',bank:'World Bank · Nigeria Development Update',stock:'DMO · Public debt',external:'DMO · External payments',domestic:'DMO · Domestic payments',budget:'Budget Office · Quarterly implementation'};
function node(tag,text){
  const n=document.createElement(tag);
  n.textContent=text;
  return n;
}
function link(text,href){
  const a=node('a',text+' ↗');
  if(href?.startsWith('https://'))a.href=href;
  return a;
}
const model=el('model');
let quote;
function simulate(){
  const [revenue,rate,fx,principal,share]=[...model.querySelectorAll('input')].map(input=>{
    const v=input.valueAsNumber;
    input.parentElement.querySelector('output').textContent=input.name==='principal'?'₦'+v:v+(input.name==='rate'?' pp':'%');
    return v;
  });
  const cost=(49.5+principal*rate/100)*(1+fx*share/10000)/(1+revenue/100);
  el('cost').textContent='₦'+cost.toFixed(2);
  el('paid').style.width=Math.min(100,cost)+'%';
  el('leftover').textContent='₦'+Math.abs(100-cost).toFixed(2)+(cost>100?' above revenue':' remaining before other spending');
  el('fx-rate').textContent=quote?'CBN central rate on '+quote.date+' · ₦'+quote.rate.toFixed(2)+' per US$1. Scenario · ₦'+(quote.rate*(1+fx/100)).toFixed(2):'';
}
model.oninput=simulate;
model.onreset=()=>requestAnimationFrame(simulate);
simulate();

function comparison(entry){
  const data=entry.data;
  const slider=el('peer-year'),peer=el('peer');
  const years=Object.keys(data.NGA).map(Number);
  const start=years[0],end=years.at(-1);
  el('start-year').textContent=slider.min=start;
  el('end-year').textContent=slider.max=end;
  slider.value=Math.min(end,Number(entry.checked.slice(0,4))-1);
  for(const [code,name] of Object.entries(names))peer.add(new Option(name,code));
  const annual=el('annual');
  annual.append(link('IMF DataMapper · GGXWDG_NGDP',entry.source));
  const list=node('div','');
  annual.append(list);
  function draw(){
    const year=slider.valueAsNumber, selected=peer.value;
    el('period').textContent=year;
    const max=Math.max(100,...Object.values(data).map(s=>s[year]??0));
    const bars=el('bars');
    bars.replaceChildren();
    for(const [code,name] of Object.entries(names)){
      const value=data[code][year];
      const row=node('button','');
      row.setAttribute('aria-pressed',String(selected===code));
      const bar=node('i','');
      bar.style.width=(value||0)/max*100+'%';
      row.append(node('span',name),bar,node('b',value==null?'—':value.toFixed(1)+'%'));
      row.onclick=()=>{peer.value=code;draw();bars.querySelector('[aria-pressed=true]').focus({preventScroll:true})};
      bars.append(row);
    }
    const series=data[selected];
    const ceiling=Math.max(20,Math.ceil(Math.max(...Object.values(series))/20)*20);
    const x=y=>50+470*(y-start)/(end-start);
    const y=v=>198-165*v/ceiling;
    const svg=el('history-line');
    svg.replaceChildren();
    function add(tag,attrs,text=''){
      const n=document.createElementNS(svg.namespaceURI,tag);
      for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
      n.textContent=text;
      svg.append(n);
    }
    for(const v of [0,ceiling/2,ceiling]){
      add('line',{x1:50,x2:520,y1:y(v),y2:y(v),stroke:'#b8c3b7'});
      add('text',{x:43,y:y(v)+5,'text-anchor':'end'},v+'%');
    }
    const current=+entry.checked.slice(0,4);
    for(let t=start;t<=end;t++){
      if(series[t]!=null && t>start && series[t-1]!=null)add('line',{x1:x(t-1),y1:y(series[t-1]),x2:x(t),y2:y(series[t]),stroke:'#084539','stroke-width':3,'stroke-dasharray':t>current?'5 4':'none'});
      if(t%10===0 && t<end-2)add('text',{x:x(t),y:223,'text-anchor':'middle'},t);
    }
    add('line',{x1:x(year),x2:x(year),y1:18,y2:198,stroke:'#084539'});
    if(series[year]!=null)add('circle',{cx:x(year),cy:y(series[year]),r:7,fill:'#084539',stroke:'white','stroke-width':2});
    svg.setAttribute('aria-label',names[selected]+' debt as % of GDP, '+start+' to '+end+'. '+year+': '+(series[year]??'missing'));
    list.replaceChildren();
    for(let t=start;t<=end;t++)list.append(node('span',t+' · '+(series[t]==null?'—':series[t]+'%')));
  }
  el('vintage').textContent='IMF series checked '+entry.checked+'. Figures may include estimates. Dashed segments show years after '+entry.checked.slice(0,4)+' (projections). Gaps indicate missing values.';
  slider.oninput=draw;
  peer.onchange=draw;
  draw();
  el('peer-chart').hidden=false;
}

function ledger(state){
  for(const [key,label] of Object.entries(labels)){
    const f=state.feeds[key];
    if(!f)continue;
    const review=state.reviews.find(r=>r.key===key);
    const row=node('div','');
    const checked=f.checked||'No successful check yet';
    const health=node('span',f.failed?(f.error||'Check failed')+' · '+(f.attempt||'').slice(0,16).replace('T',' '):'Checked · '+checked);
    if(f.failed)health.append(node('small',f.checked?'Last successful check · '+checked:checked));
    if(f.failed && f.failures)health.append(node('small',f.failures+' consecutive failed '+(f.failures===1?'check':'checks')));
    if(f.verified)health.append(node('small','Data verified · '+f.verified));
    if(review)health.append(node('small','Awaiting review · '+review.checked));
    row.append(link(label,f.listing||f.source),health);
    if(f.failed && ['stock','domestic','external'].includes(key) && f.discovered && !review){
      const name=new URL(f.discovered).pathname.split('/').at(-2).replace(/^\d+-/,'').replaceAll('-',' ').replace(/^nigeria s /, 'Nigeria’s ').replace(/^./,c=>c.toUpperCase());
      row.firstChild.append(node('small','Listed · '+name));
    }
    if(review || (f.source && f.source!==f.listing))row.append(link('Report',review?.source||f.source));
    el('feed-list').append(row);
  }
  const latest=state.observations.filter(o=>o.key==='bank' && o.measure==='Total debt service / revenue' && o.unit==='%' && o.scope==='Consolidated government' && o.status==='actual' && o.year>=2025).sort((a,b)=>b.year-a.year)[0];
  if(latest){
    const intro=el('latest-report');
    intro.hidden=false;
    intro.append(node('strong',latest.year+' · ₦'+latest.value.toFixed(2)+' of every ₦100 went to debt service. '),link('Updated World Bank figure, p. '+latest.page,latest.source+'#page='+latest.page),node('p','The interactive chart below uses the October 2026 edition.'));
  }
  for(const o of state.observations){
    const p=node('p',o.year+' · '+o.scope+' · '+o.measure+' · '+o.value+' '+o.unit+' ('+o.status+'). '+o.method+' ');
    p.append(link('Source p. '+o.page,o.source+'#page='+o.page));
    el('observations').append(p);
  }
  for(const c of state.changes){
    const p=node('p',[c.date,labels[c.key],c.event,c.id.slice(0,12)].join(' · '));
    if(c.rate)p.append(' · ₦'+(c.from?c.from+' → ₦':'')+c.rate);
    for(const r of c.revisions||[])p.append(node('span',r.country+' '+r.year+' · '+(r.from??'—')+' → '+(r.to??'—')+'%'));
    el('log').append(p);
  }
}
async function load(){
  for(const url of ['live/monitor.json','monitor.json']){
    try{
      const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)continue;
      const state=await response.json();
      if(!state.feeds || !state.changes)continue;
      quote=state.feeds.cbn?.data;
      simulate();
      if(state.feeds.imf?.data)comparison(state.feeds.imf);
      ledger(state);
      el('monitor-status').textContent=!state.feeds.imf?.data?'IMF data unavailable. See publication ledger.':url.startsWith('live')?'':'Showing the saved edition. Live checks unavailable.';
      return;
    }catch(error){console.warn('Publication archive unavailable',error.message)}
  }
  el('monitor-status').textContent='History unavailable. Reload to retry. The simulator works independently.';
}
load();

// Supplemental facts are separate from the pinned series and its denominator.
async function loadFacts(){
  const {supabase}=await import('/supabase.js?v=3.28.0');
  const {data,error}=await supabase.rpc('published_debt');
  if(error)throw error;
  const panel=el('reviewed-facts');
  if(data.length)panel.append(node('h3','Reviewed figures'));
  for(const r of data){
    const period=r.starts===r.period?r.period:r.starts+' to '+r.period;
    const p=node('p',[period,({stock:"Public debt",domestic:"Domestic service",external:"External service"})[r.feed],r.coverage,Number(r.amount).toLocaleString('en',{maximumFractionDigits:12})+' '+r.unit].join(' · ')+'. ');
    if(r.citation.startsWith('https://'))p.append(link(r.publisher+' · p. '+r.page,r.citation));
    if(r.publisher==='NBS')p.append(' Based on DMO data.');
    panel.append(p);
  }
}
loadFacts().catch(()=>{el('reviewed-facts').textContent='Supplemental figures unavailable. Reload to retry.'});
