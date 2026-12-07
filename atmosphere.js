/** Small progressive enhancements. All content remains readable without JS. */
let readerSize = null;

export function enhanceFeel(doc) {
  enhanceChapters(doc);
  enhanceReader();
}

function enhanceChapters(doc) {
  const explorer = document.querySelector('[data-chapter-explorer]');
  const list = document.querySelector('[data-cms-list="bookChapters"]');
  if (!explorer || !list) return;
  const previous = explorer.querySelector('[aria-pressed="true"]')?.dataset.group || '';
  const chapters = doc.collections.books[0]?.chapters || [];
  const groupOf = chapter => String(chapter.status || '').split('·').slice(1).join('·').trim() || 'Other';
  const groups = [...new Set(chapters.map(groupOf))];
  explorer.replaceChildren();
  explorer.hidden = groups.length < 2;
  if (explorer.hidden) {
    for (const row of list.children) row.hidden = false;
    return;
  }
  const controls = document.createElement('div');
  controls.className = 'chapter-filters';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Explore chapters by subject');
  const status = document.createElement('p');
  status.className = 'chapter-count';
  status.setAttribute('role', 'status');
  const rows = [...list.children];
  const select = group => {
    let count = 0;
    rows.forEach((row, index) => {
      row.hidden = Boolean(group && groupOf(chapters[index] || {}) !== group);
      if (!row.hidden) count++;
    });
    controls.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.group === group)));
    const message = `${count} ${count === 1 ? 'chapter' : 'chapters'}${group ? ' · ' + group : ' · All subjects'}`;
    status.textContent = message;
  };
  for (const group of ['', ...groups]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.group = group;
    button.textContent = group || 'Everything';
    button.addEventListener('click', () => select(group));
    controls.appendChild(button);
  }
  explorer.append(controls, status);
  select(groups.includes(previous) ? previous : '');
}

function enhanceReader() {
  const body = document.querySelector('[data-cms-post-body], [data-cms-chapter-body]');
  let toolbar = document.querySelector('.reading-tools');
  if (!body?.textContent.trim()) { toolbar?.remove(); return; }
  if (toolbar) {
    toolbar.querySelector('[data-reader-contents]').hidden = !document.querySelector('.article-contents');
    return;
  }
  toolbar = document.createElement('nav');
  toolbar.className = 'reading-tools';
  toolbar.setAttribute('aria-label', 'Reading controls');
  const back = document.createElement('a');
  const isChapter = body.hasAttribute('data-cms-chapter-body');
  back.href = isChapter ? '/books/' : '/writing/';
  back.textContent = isChapter ? '← Books' : '← Writing';
  toolbar.appendChild(back);
  const contents = document.createElement('button');
  contents.type = 'button';
  contents.dataset.readerContents = '';
  contents.textContent = 'Contents ↑';
  contents.hidden = !document.querySelector('.article-contents');
  contents.addEventListener('click', () => {
    const details = document.querySelector('.article-contents');
    if (!details) return;
    details.open = true;
    details.querySelector('summary').focus({preventScroll:true});
    details.scrollIntoView({block:'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  });
  toolbar.appendChild(contents);
  const smaller = document.createElement('button');
  const larger = document.createElement('button');
  smaller.type = larger.type = 'button';
  smaller.textContent = 'A−'; larger.textContent = 'A+';
  smaller.setAttribute('aria-label','Decrease text size');
  larger.setAttribute('aria-label','Increase text size');
  const status = document.createElement('span');
  status.className = 'sr-only';
  status.setAttribute('role','status');
  if (readerSize === null) readerSize = parseFloat(getComputedStyle(body).fontSize);
  const resize = delta => {
    readerSize = Math.min(28, Math.max(18, readerSize + delta));
    document.documentElement.style.setProperty('--reader-size', `${readerSize}px`);
    smaller.disabled = readerSize <= 18;
    larger.disabled = readerSize >= 28;
    status.textContent = `Text size ${readerSize} pixels`;
  };
  smaller.addEventListener('click',()=>resize(-2));
  larger.addEventListener('click',()=>resize(2));
  toolbar.append(smaller, larger, status);
  document.body.appendChild(toolbar);
  resize(0);
}
