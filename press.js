const $ = selector => document.querySelector(selector);
const clock = $('[data-clock]');
if (clock) {
  const lagos = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',hour:'2-digit',minute:'2-digit'});
  const tick = () => { clock.textContent = lagos.format(new Date()) + ' WAT'; };
  tick();
  setInterval(tick, 15000);
}

function button(label, click) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.addEventListener('click', click);
  return el;
}

const objects = [
  ['okada',15,81], ['plastic chair',26,55], ['pure water',52,54],
  ['generator',52,81], ['ankara',89,31], ['jerry can',90,80]
];
const daily = Math.floor((Date.now()+3600000)/86400000) % objects.length;
if ($('.journal-book-copy')) {
  const link = document.createElement('a');
  link.className = 'daily-object';
  link.href = '/books/?object='+daily+'#objects';
  link.textContent = 'Today’s object · '+objects[daily][0]+' ↗';
  $('.journal-book-copy').append(link);
}
let chosen = Number(new URLSearchParams(location.search).get('object') ?? daily);
function showScene() {
  const scene = $('.scene');
  if (!scene) return;
  const chapters = [...document.querySelectorAll('[data-cms-list="bookChapters"] article')];
  const story = $('#object-story');
  const pins = [];
  objects.forEach(([name,x,y],i) => {
    const chapter = chapters.find(c=>c.querySelector('h3')?.textContent.toLowerCase().includes(name));
    if (!chapter) return;
    const select = () => {
      chosen = i;
      for (const b of pins) b.setAttribute('aria-pressed',String(b===pin));
      story.replaceChildren(...[...chapter.children].map(el=>el.cloneNode(true)));
    };
    const pin = button(String(i+1),select);
    pin.style.left = x+'%';
    pin.style.top = y+'%';
    pin.setAttribute('aria-label',name);
    pins.push(pin);
    pin.dataset.index = i;
  });
  scene.replaceChildren(scene.querySelector('img'), ...pins);
  (pins.find(p=>Number(p.dataset.index)===chosen) || pins[0])?.click();
}

if ($('#poses')) {
  const poses = {read:'Reading',think:'Thinking',draft:'Drafting',watch:'Watching',research:'Researching',wait:'Waiting',wave:'Waving'};
  for (const [pose,label] of Object.entries(poses)) {
    const b = button(label,()=>{
      $('.ola-desk img').src = '/assets/ola/'+pose+'.svg';
      $('.ola-desk img').alt = 'Ola '+label.toLowerCase();
      for (const el of $('#poses').children) el.setAttribute('aria-pressed',String(el===b));
    });
    $('#poses').append(b);
  }
  $('#poses').firstChild.click();
}

if ($('#topics')) {
  const toggle = $('#view-map');
  const topics = [...$('#topics').children];
  let map = false;
  function draw(){
    const current = topics.find(a=>a.hash===location.hash) || topics[0];
    $('#topics').classList.toggle('orbit',map);
    toggle.textContent = map ? 'Show list' : 'Show map';
    for (const a of topics) {
      if (a===current) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
      $(a.hash).hidden = map && a!==current;
    }
  }
  for (const a of topics) a.addEventListener('click',e=>{
    if (!map || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash!==a.hash) history.pushState(null,'',a.hash);
    draw();
  });
  toggle.hidden = false;
  toggle.onclick = ()=>{map=!map;draw()};
  addEventListener('hashchange',draw);
  draw();
}

function saved(key,value){
  try {
    if (value===undefined) return localStorage.getItem(key);
    localStorage.setItem(key,String(value));
  } catch { /* Private browsing still supports the session controls. */ }
}
let stopReader;
function reader(){
  const bar = $('.reading-tools');
  const body = $('[data-cms-post-body], [data-cms-chapter-body]');
  const key = 'position:'+location.pathname+location.search+(location.hash.includes('=')?location.hash:'');
  if (bar && bar.dataset.position===key) return;
  stopReader?.();
  if (!bar || !body) return;
  bar.dataset.position = key;
  const root = document.documentElement;
  const panel = document.createElement('div');
  panel.className = 'paper-options';
  panel.hidden = true;
  const more = button('•••',()=>open(panel.hidden));
  more.setAttribute('aria-label','Reading options');
  function open(on){
    panel.hidden = !on;
    more.setAttribute('aria-expanded',String(on));
  }
  open(false);
  let quote = '';
  const exit = e=>{
    if (e.key==='Escape' && !panel.hidden) { open(false); more.focus(); }
    if (e.type==='pointerdown' && !bar.contains(e.target)) { quote = ''; open(false); }
  };
  document.addEventListener('keydown',exit);
  document.addEventListener('pointerdown',exit);
  const papers = ['Light','Sepia','Dark'];
  const colors = papers.map(name=>button(name,()=>paper(name)));
  function paper(name){
    root.dataset.theme = name.toLowerCase();
    saved('paper',name);
    colors.forEach((el,i)=>el.setAttribute('aria-pressed',String(name===papers[i])));
  }
  if (papers.includes(saved('paper'))) paper(saved('paper'));
  const message = document.createElement('small');
  message.setAttribute('role','status');
  const selection = ()=>{
    const s = getSelection();
    if (s && !s.isCollapsed) quote = body.contains(s.anchorNode) && body.contains(s.focusNode) ? s.toString().trim() : '';
  };
  document.addEventListener('selectionchange',selection);
  const copy = button('Copy quote',async ()=>{
    if (!quote) { message.textContent='Select a passage first.'; return; }
    try {
      await navigator.clipboard.writeText('“'+quote+'” — Tobi Lawson, '+$('article h1').textContent.trim()+' '+location.href);
      message.textContent='Copied with attribution.';
    } catch { message.textContent='Use your device’s Copy command.'; }
  });
  panel.append(...colors,copy,button('Print / PDF',()=>window.print()),message);
  bar.append(more,panel);
  const line = document.createElement('div');
  line.className = 'reading-progress';
  document.body.append(line);
  const distance = ()=>Math.max(1,body.offsetHeight-innerHeight);
  const previous = Number(saved(key));
  const resume = button('Continue at '+Math.round(previous*100)+'% →',()=>{
    scrollBy(0,body.getBoundingClientRect().top+distance()*previous);
    resume.remove();
  });
  resume.className = 'resume';
  if (previous>.03 && previous<.99 && (!location.hash || location.hash.includes('='))) body.before(resume);
  let timer;
  function measure(){
    const ratio = Math.min(1,Math.max(0,-body.getBoundingClientRect().top/distance()));
    line.style.transform = 'scaleX('+ratio+')';
    return ratio;
  }
  function update(){
    const ratio = measure();
    clearTimeout(timer);
    timer = setTimeout(()=>saved(key,ratio),250);
  }
  measure();
  addEventListener('scroll',update,{passive:true});
  addEventListener('resize',measure);
  stopReader = ()=>{
    clearTimeout(timer);
    removeEventListener('scroll',update);
    removeEventListener('resize',measure);
    document.removeEventListener('selectionchange',selection);
    document.removeEventListener('keydown',exit);
    document.removeEventListener('pointerdown',exit);
    for(const el of [more,panel,line,resume]) el.remove();
  };
}
function enhance(){
  showScene();
  queueMicrotask(reader);
}
document.addEventListener('journal-ready',enhance);
enhance();

const summaries = $('[data-summaries]');
if (summaries) {
  const list = $('#letters');
  function showSummaries(on) {
    list.classList.toggle('brief', !on);
    summaries.setAttribute('aria-pressed',String(on));
    summaries.textContent = on ? 'Hide summaries' : 'Show summaries';
  }
  showSummaries(summaries.getAttribute('aria-pressed')==='true');
  summaries.hidden=false;
  summaries.onclick=()=>showSummaries(list.classList.contains('brief'));
}

const linksMenu = $('.folio-end details');
if (linksMenu) {
  document.addEventListener('click',event=>{
    if(!linksMenu.contains(event.target))linksMenu.open=false;
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && linksMenu.open) {
      linksMenu.open=false;
      linksMenu.querySelector('summary').focus();
    }
  });
}
