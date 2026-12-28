import {supabase as db} from '/supabase.js?v=3.28.0';
import {esc} from '/content-store.js?v=3.30.0';
import {compare,summarize} from './studio-data.js';

const names={stock:'Public debt stock',domestic:'Domestic service',external:'External service'};
const number=n=>Number(n||0).toLocaleString('en',{maximumFractionDigits:12});
const date=t=>t?new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Africa/Lagos'}):'—';
const options=list=>list.map(v=>`<option>${v}</option>`).join('');
function table(labels,rows){
  return `<div class="studio-scroll"><table><thead><tr>${labels.map(l=>`<th>${l}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(cells=>`<tr>${cells.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
async function all(query){
  const rows=[];
  for(;;){
    const {data,error}=await query().range(rows.length,rows.length+499);
    if(error)throw error;
    rows.push(...data);
    if(data.length<500)return rows;
  }
}
function report(el,err){
  el.textContent=(err.message||'Connection failed')+' · Check your connection, administrator access and deploy/studio.sql.';
}
export async function mountStudio(el,tab){
  if(tab==='audience'){
    el.innerHTML=`<div class="studio-head"><h2>Readership</h2><select aria-label="Reporting period"><option value="7">7 days</option><option selected value="30">30 days</option><option value="90">90 days</option></select><button>Refresh</button></div><div data-results></div>`;
    const results=el.querySelector('[data-results]');
    let version=0;
    async function load(){
      const id=++version;
      results.textContent='Loading readership…';
      const days=Number(el.querySelector('select').value);
      const dates=Array.from({length:days},(_,i)=>new Date(Date.now()+3600000-(days-1-i)*86400000).toISOString().slice(0,10));
      try{
        const rows=await all(()=>db.from('reader_totals').select('*').gte('day',dates[0]).order('day').order('page').order('metric').order('target'));
        if(id!==version)return;
        if(!rows.length){results.textContent='No visits recorded in this period. Tracking begins after deployment.';return}
        const {totals:t,pages,days:daily,links,sources}=summarize(rows);
        const max=Math.max(1,...daily.values());
        const clicks=o=>(o.click||0)+(o.outbound||0)+(o.download||0);
        const ranked=(map,label)=>table([label,'Count'],[...map].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([key,n])=>[esc(key),number(n)]));
        results.innerHTML=`<div class="counts">${Object.entries({'Page views':t.view,Reads:t.read,Finishes:t.finish,Clicks:clicks(t),Downloads:t.download,'Active minutes':Math.round((t.seconds15||0)/4)}).map(([k,v])=>`<div>${k}<strong>${number(v)}</strong></div>`).join('')}</div>
        <button data-export-data>Download daily totals</button><h3>Daily views</h3><div class="bars">${dates.map(d=>`<i tabindex="0" aria-label="${d} · ${daily.get(d)||0} views" style="height:${100*(daily.get(d)||0)/max}%"></i>`).join('')}</div>
        <div class="axis"><span>${date(dates[0])}</span><span>Peak ${number(max)}</span><span>${date(dates.at(-1))}</span></div>
        <p>${number(t.mobile)} mobile · ${number(t.desktop)} desktop · Lagos time</p>
        <h3>Pages</h3>${table(['Path','Views','Halfway','Reads','Finishes','Clicks'],[...pages].sort((a,b)=>(b[1].view||0)-(a[1].view||0)).map(([p,v])=>[esc(p),...[v.view,v.half,v.read,v.finish,clicks(v)].map(number)]))}
        <p>Essay reads require 30 active seconds and 50% depth. Finishes require 30 seconds and 90%. Active time is sampled every 15 seconds. Repeat visits count.</p>
        <h3>Referrals</h3>${ranked(sources,'Source')}<h3>Link activity</h3>${ranked(links,'Page → destination')}`;
        results.querySelector("[data-export-data]").onclick=()=>{
          const csv=["Date,Page,Metric,Destination,Count",...rows.map(r=>[r.day,r.page,r.metric,r.target,r.hits].map(v=>String(v).replace(/^[=+@-]/,"")).join(","))].join("\r\n");
          const a=document.createElement("a");
          a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
          a.download="readership-"+dates.at(-1)+".csv";
          a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
        };
      }catch(e){if(id===version)report(results,e)}
    }
    el.querySelector('select').onchange=el.querySelector('button').onclick=load;
    return load();
  }
  el.innerHTML=`<div class="studio-head"><h2>Debt evidence</h2><button data-refresh>Refresh</button></div>
    <div data-health>Checking feeds…</div>
    <details><summary>Official sources</summary><p>Check period, coverage and units before comparing. Use the NBS catalogue for stock only.</p>
    <p><a href="https://microdata.nigerianstat.gov.ng/index.php/catalog/172/related-materials" target="_blank" rel="noopener">NBS stock reports ↗</a> · <a href="https://www.cbn.gov.ng/" target="_blank" rel="noopener">CBN ↗</a> · <a href="https://budgetoffice.gov.ng/index.php/resources/internal-resources/reports/quarterly-budget-implementation" target="_blank" rel="noopener">Budget reports ↗</a> · <a href="https://www.dmo.gov.ng/contact-us" target="_blank" rel="noopener">Contact DMO ↗</a></p></details>
    <details><summary>Submit a private PDF</summary>
    <p>Use an official publication. Enter one reported figure exactly as printed. For stock, use the same start and end date.</p>
    <form class="evidence">
    <label>Publisher<select name="publisher">${options(['DMO','NBS','CBN','Budget Office','World Bank'])}</select></label>
    <label>Official publication URL<input required type="url" name="citation" maxlength="500" pattern="https://.*"></label>
    <label>Measure<select name="feed">${Object.entries(names).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Coverage<select name="coverage">${options(['Federal and states','Federal','States'])}</select></label>
    <label>Start<input required type="date" name="starts"></label><label>End<input required type="date" name="period"></label>
    <label>Unit<select name="unit">${options(['NGN million','NGN billion','NGN trillion','USD million','USD billion'])}</select></label>
    <label>Amount<input required type="number" min="0" step="any" name="amount"></label>
    <label>PDF page<input required type="number" min="1" max="10000" name="page"></label>
    <label>PDF · up to 12 MB<input required type="file" name="pdf" accept="application/pdf"></label>
    <button>Queue for scanning</button></form></details>
    <p role="status"></p><h3>Private inbox</h3>
    <p>NBS republishes DMO stock figures. Agreement checks the transcription only. Check the original, dates, units and coverage. A number on a page alone cannot establish accuracy. Accepting evidence keeps it private.</p>
    <div data-inbox>Loading documents…</div>`;
  const form=el.querySelector('form'),status=el.querySelector('[role=status]'),inbox=el.querySelector('[data-inbox]');
  async function health(){
    const section=el.querySelector('[data-health]');
    try{
      const m=await (await fetch('/debt/live/monitor.json',{cache:'no-store'})).json();
      section.innerHTML=table(['Source','Status','Last attempt','Verified','Retry after'],Object.entries(m.feeds).map(([k,f])=>[
        names[k]||esc(k.toUpperCase()),f.failed?`<b>${esc(f.error||'Failed')} × ${f.failures}</b>`:'Available',date(f.attempt||f.checked),date(f.verified),f.retryAfter?esc(new Date(f.retryAfter).toLocaleString('en-GB',{timeZone:'Africa/Lagos'})):'—']))+
        `<p>${m.reviews.length} public source reviews pending · Lagos time</p>
        <details><summary>Publication history</summary>${table(['Date','Source','Change'],m.changes.map(c=>[date(c.date),esc(c.key),esc(c.event)]))}</details>`;
    }catch{section.textContent='Live monitor unavailable. Private review remains available.'}
  }
  async function refresh(){
    health();
    try{
      const rows=await all(()=>db.from('debt_inbox').select('*').order('created_at',{ascending:false}).order('id'));
      inbox.innerHTML=rows.map(r=>`<article><small>${date(r.created_at)} · ${esc(r.status)}</small>
        <h4>${esc(r.publisher)} · ${names[r.feed]} · ${number(r.amount)} ${esc(r.unit)}</h4>
        ${esc(r.coverage)} · ${date(r.starts)} – ${date(r.period)} · p. ${r.page}
        <p>${esc(r.citation)}</p><code>${esc(r.digest)}</code>
        <p>${esc(r.evidence||'Waiting for VPS scan')}</p>
        ${['ready','accepted','published'].includes(r.status)?`<strong>${esc(compare(r,rows))}</strong> <button data-action="open">View PDF</button>`:''}
        ${r.status==='ready'?'<button data-action="accepted">Accept evidence</button>':''}
        ${r.status==='accepted'?'<button data-action="published">Publish fact and citation</button>':''}
        ${r.status==='published'?'<button data-action="accepted">Withdraw from ledger</button>':''}
        ${['retry','blocked'].includes(r.status)?'<button data-action="queued">Retry</button>':''}
        ${['ready','accepted','blocked','retry','inspect'].includes(r.status)?'<button data-action="rejected">Reject</button>':''}
        </article>`).join('')||'No submissions yet.';
      inbox.querySelectorAll('article').forEach((card,i)=>card.onclick=async e=>{
        const action=e.target.dataset.action;
        if(!action)return;
        const row=rows[i];
        try{
          if(action==='open'){
            const {data,error}=await db.storage.from('debt-inbox').createSignedUrl(row.id+'.pdf',60);
            if(error)throw error;
            window.open(data.signedUrl,'_blank','noopener,noreferrer');return;
          }
          if(action!=='queued'&&!confirm(action==='published'?'Publish the amount, period, coverage, publisher, page and official URL to the public ledger?':row.status==='published'?'Withdraw this fact from the public ledger?':action==='accepted'?'Have you verified the original and resolved any discrepancies?':'Reject this evidence?'))return;
          const {error}=await db.rpc('review_document',{doc:row.id,decision:action});
          if(error)throw error;
          status.textContent='Review saved.';
          await refresh();
        }catch(e){report(status,e)}
      });
    }catch(e){report(inbox,e)}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const {pdf,...row}=Object.fromEntries(new FormData(form));
    if(pdf.size>12582912||pdf.type!=='application/pdf'||!pdf.size){status.textContent='Select a PDF up to 12 MB.';return}
    if(row.starts>row.period||row.feed==='stock'&&row.starts!==row.period||!(Number(row.amount)>0)){
      status.textContent='Check dates and amount. Stock requires identical dates.';return;
    }
    let url;
    try{url=new URL(row.citation)}catch{status.textContent="Enter a valid official URL.";return}
    const domain={DMO:'dmo.gov.ng',NBS:'nigerianstat.gov.ng',CBN:'cbn.gov.ng','World Bank':'worldbank.org','Budget Office':'budgetoffice.gov.ng'}[row.publisher];
    if(url.username||url.password||url.port||url.search||url.hash||!(url.hostname===domain||url.hostname.endsWith('.'+domain))){
      status.textContent='Use an official '+domain+' page without credentials, query or fragment.';return;
    }
    const button=form.querySelector('button');
    button.disabled=true;
    status.textContent='Uploading privately…';
    try{
      row.id=crypto.randomUUID();
      row.digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await pdf.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
      const duplicate=await db.from('debt_inbox').select('status').match(Object.fromEntries(Object.entries(row).filter(([k])=>k!=='id'))).limit(1);
      if(duplicate.error)throw duplicate.error;
      if(duplicate.data.length){status.textContent='Already submitted · '+duplicate.data[0].status;return}
      const {error}=await db.storage.from('debt-inbox').upload(row.id+'.pdf',pdf);
      if(error)throw error;
      const saved=await db.from('debt_inbox').insert(row);
      if(saved.error)throw saved.error;
      form.reset();form.closest('details').open=false;
      status.textContent='Queued. Refresh after the next five-minute check.';
      await refresh();
    }catch(err){report(status,err)}finally{button.disabled=false}
  };
  el.querySelector('[data-refresh]').onclick=refresh;
  await refresh();
}
