'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const state = { measure: 'total', year: 2025, data: null };
  const precisionNames = { chart_approximation: 'Chart approximation', reported_rounded: 'Published rounded ratio', calculated_rounded_inputs: 'Calculated from rounded inputs', unavailable: 'No verified numeric value' };
  const readLocation = () => {
    const query = new URLSearchParams(location.search);
    state.measure = query.get('measure') === 'interest' ? 'interest' : 'total';
    const year = Number(query.get('year'));
    state.year = [2023, 2024, 2025, 2026].includes(year) ? year : 2025;
  };
  const valueOf = p => p.interestGdp !== undefined ? p.interestGdp / p.revenueGdp * 100 : p.value;
  const displayOf = p => p.display || `≈${valueOf(p).toFixed(1)}%`;
  const sourceOf = p => `${state.data.sourceUrl}#page=${p.page}`;
  function setState(measure, year, push = true) {
    state.measure = measure; state.year = Math.min(2026, Math.max(2023, Number(year)));
    if (push) {
      const url = new URL(location.href);
      url.searchParams.set('measure', state.measure); url.searchParams.set('year', state.year);
      history.replaceState(null, '', url);
    }
    render();
  }
  function drawChart(series) {
    const chart = $('chart');
    const width = chart.clientWidth || 640, height = chart.clientHeight || 290;
    const left = 44, right = 32, top = 42, bottom = height - 36;
    const x = year => left + (year - 2023) / 3 * (width - left - right);
    const y = value => bottom - value / 100 * (bottom - top);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('role','img'); svg.setAttribute('aria-label', `${series.label} as a share of revenue. ${series.points.map(p=>`${p.year}: ${displayOf(p)}`).join('; ')}. Approximate values are labelled.`);
    const add = (tag, attrs, content) => {
      const el = document.createElementNS(ns,tag); Object.entries(attrs).forEach(([k,v])=>el.setAttribute(k,v));
      if(content !== undefined) el.textContent = content; svg.appendChild(el); return el;
    };
    if(state.measure==='interest') add('rect', {x:(x(2025)+x(2026))/2,y:top-24,width:(width-right)-(x(2025)+x(2026))/2,height:bottom-top+24,class:'estimate-zone'});
    [0,25,50,75,100].forEach(v=>{
      add('line',{x1:left,y1:y(v),x2:width-right,y2:y(v),class:'grid'});
      add('text',{x:left-10,y:y(v)+4,'text-anchor':'end'},`${v}%`);
    });
    add('line',{x1:x(state.year),y1:top-10,x2:x(state.year),y2:bottom,class:'selection'});
    for(let i=1;i<series.points.length;i++) {
      const a=series.points[i-1], b=series.points[i];
      if(valueOf(a)!==null && valueOf(b)!==null) add('path',{d:`M${x(a.year)},${y(valueOf(a))} L${x(b.year)},${y(valueOf(b))}`,class:`series${b.status==='Estimate'?' estimate-line':''}`});
    }
    series.points.forEach(p=>{
      add('text',{x:x(p.year),y:height-8,'text-anchor':'middle'},String(p.year));
      const value=valueOf(p);
      if(value!==null) add('text',{x:x(p.year)+(p.year===2023?10:0),y:y(value)-18,'text-anchor':p.year===2023?'start':p.year===2026?'end':'middle',class:'point-label'},displayOf(p));
      else add('text',{x:x(p.year),y:(top+bottom)/2,'text-anchor':'middle',class:'point-label'},'No value');
    });
    chart.replaceChildren(svg);
    series.points.forEach(p=>{
      const value=valueOf(p); if(value===null)return;
      const button=document.createElement('button');
      button.type='button'; button.className=`point${p.year===state.year?' current':''}${p.precision==='reported_rounded'?' published':''}${state.measure==='interest'?' derived':''}${value===null?' missing':''}`;
      button.style.left=`${x(p.year)/width*100}%`; button.style.top=`${value===null?bottom:y(value)}px`;
      button.setAttribute('aria-label',`${p.year}: ${displayOf(p)}, ${precisionNames[p.precision]}`);
      button.setAttribute('aria-pressed',String(p.year===state.year));
      const mark=document.createElement('span'); mark.className='point-mark'; mark.setAttribute('aria-hidden','true'); button.appendChild(mark);
      button.addEventListener('click',()=>{setState(state.measure,p.year); $('chart').querySelector(`[data-year="${p.year}"]`)?.focus({preventScroll:true});});
      button.dataset.year=p.year; chart.appendChild(button);
    });
  }
  function renderTable(series) {
    $('data-rows').replaceChildren();
    series.points.forEach(p=>{
      const tr=document.createElement('tr'); if(p.year===state.year)tr.className='selected';
      const th=document.createElement('th'); th.scope='row';
      const button=document.createElement('button'); button.className='year-button'; button.type='button'; button.textContent=p.year; button.dataset.year=p.year; button.setAttribute('aria-label',`Inspect ${p.year}`); if(p.year===state.year)button.setAttribute('aria-current','true'); button.addEventListener('click',()=>{setState(state.measure,p.year); $('data-rows').querySelector(`[data-year="${p.year}"]`)?.focus({preventScroll:true});}); th.appendChild(button); tr.appendChild(th);
      const value=document.createElement('td'); value.className='num'; value.textContent=displayOf(p); if(valueOf(p)===null)value.className=''; tr.appendChild(value);
      const info=document.createElement('td'); info.textContent=p.status;
      const precision=document.createElement('span'); precision.className='row-secondary'; precision.textContent=precisionNames[p.precision]; info.appendChild(precision);
      const mobile=document.createElement('a'); mobile.className='row-secondary row-source-mobile'; mobile.href=sourceOf(p); mobile.target='_blank'; mobile.rel='noopener noreferrer'; mobile.textContent=`Source p. ${p.page}`; info.appendChild(mobile); tr.appendChild(info);
      const source=document.createElement('td'); const a=document.createElement('a'); a.href=sourceOf(p); a.target='_blank'; a.rel='noopener noreferrer'; a.textContent=`World Bank, p. ${p.page}`; source.appendChild(a); tr.appendChild(source); $('data-rows').appendChild(tr);
    });
  }
  // A full revolution represents ₦100 of the selected revenue base.
  function showNote(series, point) {
    const svg = $('engraving');
    if (!svg.childElementCount) {
      const petals = Array.from({length: 96}, (_, i) =>
        '<ellipse cx="0" cy="-141" rx="26" ry="49" transform="rotate(' + (i * 3.75) + ')"/>').join('');
      svg.innerHTML = '<g stroke="#a9e8c2" stroke-width=".55" opacity=".55">'+petals+'</g>'+
        '<circle r="102" stroke="#98bea4" stroke-width=".6"/><circle r="120" stroke="#416b59" stroke-width="12"/>'+
        '<circle id="portion" r="120" stroke="#d7f895" pathLength="100" transform="rotate(-90)" stroke-width="12" stroke-linecap="butt"/>';
      for (const year of state.data.years) {
        const button = document.createElement('button');
        button.textContent = year;
        button.addEventListener('click',()=>setState(state.measure,year));
        $('years').append(button);
      }
    }
    $('note').hidden = false;
    for (const b of $('compare').children) b.setAttribute('aria-pressed',String(b.value===state.measure));
    for (const b of $('years').children) b.setAttribute('aria-pressed',String(+b.textContent===point.year));
    const v = valueOf(point), interest = state.measure==='interest';
    const amount = v===null ? '—' : '₦'+Number(v.toFixed(1));
    const base = interest ? 'net revenue' : 'revenue';
    $('portion').style.visibility = v===null ? 'hidden' : 'visible';
    $('portion').setAttribute('stroke-dasharray',v===null ? 'none' : v+' 100');
    $('seal-year').textContent = point.year+' / '+(interest?'INTEREST':'DEBT SERVICE');
    $('amount').textContent = amount;
    $('basis').textContent = v===null ? 'Unavailable' : '≈ per ₦100 of '+base;
    $('finding').textContent = v===null ? 'This snapshot has no verified full-year total for 2026. Switch to interest only for the estimate.' :
      (point.status==='Estimate' ? 'The 2026 estimate puts interest at ' : 'In '+point.year+', '+series.label.toLowerCase()+' accounted for ')+
      'about '+amount+' of every ₦100 of government '+base+'. '+(interest?'Calculated from rounded fiscal tables.':point.precision==='chart_approximation'?'A rough reading of the World Bank chart.':'This includes both interest and principal repayments.');
  }
  function render() {
    if(!state.data)return;
    const series=state.data.series[state.measure], point=series.points.find(p=>p.year===state.year);
    $(state.measure).checked=true; $('year').value=state.year; $('year-output').textContent=state.year;
    $('year').setAttribute('aria-valuetext',`${state.year}: ${displayOf(point)}, ${precisionNames[point.precision]}`);
    $('previous').disabled=state.year===2023; $('next').disabled=state.year===2026;
    $('chart-title').textContent=series.label; $('chart-unit').textContent=series.unit;
    $('selected-year').textContent=state.year; $('selected-status').textContent=point.status;
    const val=$('selected-value'); val.textContent=displayOf(point); val.classList.toggle('empty-value',valueOf(point)===null);
    $('selected-description').textContent=series.unit;
    $('selected-precision').textContent=precisionNames[point.precision];
    $('selected-location').textContent=`${point.location}, p. ${point.page}`;
    $('selected-note').textContent=point.note;
    $('source-link').href=sourceOf(point);
    $('definition-text').textContent=series.definition; $('comparability-text').textContent=series.comparability;
    $('table-measure').textContent=`${series.label}, October 2026 edition`;
    $('precision-note').textContent=state.measure==='total'?'≈ denotes an approximation. Hollow points: coarse chart readings. Filled point: published rounded ratio. 2026 has no entered value.':'All points are calculated from rounded inputs. Squares identify the calculated series; the dashed segment and shaded area identify the 2026 estimate.';
    $('calculation').hidden=state.measure!=='interest'; $('calculation').replaceChildren();
    if(state.measure==='interest') {
      const p=document.createElement('p'); p.className='formula'; p.textContent=`(${point.interestGdp.toFixed(1)} ÷ ${point.revenueGdp.toFixed(1)}) × 100 = ${valueOf(point).toFixed(1)}%`; $('calculation').appendChild(p);
      const label=document.createElement('p'); label.textContent='Inputs: interest expense and net revenue, each as % of GDP. Source rounding limits precision.'; $('calculation').appendChild(label);
    }
    $('allocation').hidden=state.year!==2025 || state.measure!=='total';
    showNote(series,point); drawChart(series); renderTable(series);
  }
  function downloadCsv() {
    const headers=['country','year','measure','coverage','display_value','plot_value_percent','published_ratio_percent','published_qualifier','status','precision','interest_percent_gdp','net_revenue_percent_gdp','source_edition','source_location','source_url','note'];
    const rows=[headers];
    for(const [key,series] of Object.entries(state.data.series))for(const p of series.points) rows.push([state.data.country,p.year,series.label,state.data.coverage,displayOf(p),valueOf(p)===null?'':key==='interest'?valueOf(p).toFixed(1):valueOf(p),p.publishedValue??'',p.publishedQualifier??'',p.status,p.precision,p.interestGdp??'',p.revenueGdp??'',state.data.edition,`${p.location}; p. ${p.page}`,sourceOf(p),p.note]);
    const csv='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'}), url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download='nigeria-debt-service-world-bank-2023-2026.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function load() {
    $('load-status').hidden=false; $('load-status').textContent='Loading the verified snapshot…'; $('retry').hidden=true; $('loading-skeleton').hidden=false;
    try {
      const response=await fetch('data.json'); if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const data=await response.json();
      if(!data.series?.total?.points || !data.series?.interest?.points)throw new Error('Incomplete snapshot');
      state.data=data; $('workspace').hidden=false; $('load-status').hidden=true; $('loading-skeleton').hidden=true; $('measures').disabled=false; $('download').disabled=false; render();
    } catch(error) { $('loading-skeleton').hidden=true; $('load-status').textContent='The data snapshot could not load. Retry, or inspect the World Bank report in Sources & validation below.'; $('retry').hidden=false; }
  }
  readLocation();
  document.querySelectorAll('input[name=measure]').forEach(el=>el.addEventListener('change',()=>setState(el.value,state.year)));
  for (const b of $('compare').children) b.addEventListener('click',()=>setState(b.value,state.year));
  $('year').addEventListener('input',e=>setState(state.measure,e.target.value));
  $('previous').addEventListener('click',()=>setState(state.measure,state.year-1)); $('next').addEventListener('click',()=>setState(state.measure,state.year+1));
  $('download').addEventListener('click',downloadCsv); $('retry').addEventListener('click',load);
  window.addEventListener('popstate',()=>{readLocation();render();});
  let frame; window.addEventListener('resize',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(state.data)drawChart(state.data.series[state.measure]);});});
  load();
})();
