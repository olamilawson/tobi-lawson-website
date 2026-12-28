import {SUPABASE_URL,SUPABASE_ANON_KEY} from '/supabase.js?v=3.28.0';

function track(){
  const page=location.pathname.replace(/index\.html$/,'').slice(0,180);
  if(!/^(www\.)?tobilawson\.com$/.test(location.hostname)||navigator.doNotTrack==='1'||
    navigator.globalPrivacyControl||navigator.webdriver||/^\/(admin|ola|desk|drafts)/.test(page))return;
  function send(m,t=''){
    fetch(SUPABASE_URL+'/rest/v1/rpc/count_reader',{method:'POST',keepalive:true,credentials:'omit',
      referrerPolicy:'no-referrer',headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({p:page,m,t:t.slice(0,180)})}).catch(()=>{});
  }
  const seen=new Set();
  function once(m){if(!seen.has(m)){seen.add(m);send(m)}}
  function start(){
    if(document.hidden||seen.has('view'))return;
    once('view');
    send(innerWidth<760?'mobile':'desktop');
    const from=document.referrer?new URL(document.referrer).hostname:'direct';
    send('referral',from===location.hostname?'internal':from);
  }
  start();
  document.addEventListener('visibilitychange',start);
  let clicks=0;
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href]');
    if(!a||!e.isTrusted||clicks++>=60)return;
    const url=new URL(a.href,location.href);
    if(!/^https?:$/.test(url.protocol))return;
    const outside=url.origin!==location.origin;
    send(a.hasAttribute('download')||/\.(pdf|csv|zip)$/i.test(url.pathname)?'download':outside?'outbound':'click',
      outside?url.hostname:url.pathname+(/^#[\w-]+$/.test(url.hash)?url.hash:''));
  },true);
  let last=Date.now(),seconds=0;
  for(const event of ['scroll','keydown','pointerdown','visibilitychange'])
    document.addEventListener(event,()=>{last=Date.now()},{passive:true});
  setInterval(()=>{
    if(document.hidden||Date.now()-last>60000||seconds>=3600)return;
    if(++seconds%15===0)send('seconds15');
    const article=document.querySelector('[data-cms-post-body]');
    if(!article||!article.textContent.trim())return;
    const box=article.getBoundingClientRect();
    if(!box.height)return;
    const depth=(innerHeight-box.top)/box.height;
    if(depth>=.5)once('half');
    if(seconds>=30&&seen.has('half'))once('read');
    if(seconds>=30&&depth>=.9)once('finish');
  },1000);
}
track();
