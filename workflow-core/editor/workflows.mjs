export function freeId(title,taken,fallback='step'){
  const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const base=/^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug) && !/^(true|false|yes|no|null|nan|inf|on|off)$/.test(slug)?slug:fallback;
  let id=base,n=2;while(taken.includes(id))id=base+'-'+n++;
  return id;
}

const visibleSteps = model => model.allSteps.filter(s => !s.terminal || s.calls);

export function workflowColumns(models) {
  const names = Object.keys(models).sort();
  const steps = new Map(names.map(f => [f,visibleSteps(models[f])]));
  const targets = new Map(names.map(f => [f,steps.get(f).map(s => s.calls).filter(to => steps.get(to)?.length)]));
  const incoming = new Map(names.map(f => [f,0]));
  for (const list of targets.values()) for (const to of list) incoming.set(to,incoming.get(to)+1);
  const linked = names.filter(f => incoming.get(f) || targets.get(f).length);
  const isolated = names.filter(f => !incoming.get(f) && !targets.get(f).length);
  const order = (a,b) => incoming.get(b)-incoming.get(a) || targets.get(a).length-targets.get(b).length;
  const active = new Set(), forward = new Map(), sorted = [];
  // A return to an ancestor stays on the map but cannot increase its column.
  function visit(f) {
    if (forward.has(f)) return;
    active.add(f);
    const next = [];
    forward.set(f,next);
    for (const to of targets.get(f)) {
      if (active.has(to)) continue;
      next.push(to);
      visit(to);
    }
    active.delete(f);
    sorted.push(f);
  }
  linked.sort(order);
  linked.filter(f => !incoming.get(f)).forEach(visit);
  linked.forEach(visit);
  const depth = new Map(linked.map(f => [f,0]));
  for (const f of sorted.reverse()) {
    for (const to of forward.get(f)) depth.set(to,Math.max(depth.get(to),depth.get(f)+1));
  }
  const columns = [[]];
  for (const f of linked) (columns[depth.get(f)] ??= []).push(f);
  columns.at(-1).push(...isolated);
  return columns;
}

export function allWorkflows(models,{T,esc,button,canMake,dirty}) {
  if (!Object.keys(models).length) return `<div class="empty"><h2>${T('No workflows in this project')}</h2><p>${T('A workflow is the steps a card goes through.')}</p>${canMake?button('new',T('New workflow'),'',false,'pri'):''}</div>`;
  const columns = workflowColumns(models);
  const steps = new Map(columns.flat().map(f => [f,visibleSteps(models[f])]));
  const sources = new Map();
  for (const [f,list] of steps) for (const s of list) {
    if (!steps.get(s.calls)?.length) continue;
    if (!sources.has(s.calls)) sources.set(s.calls,[]);
    sources.get(s.calls).push(models[f].title.replace(/ workflow$/,'')+' · '+s.title);
  }
  function box(f) {
    const title = esc(models[f].title), links = [];
    const tag = dirty.has(f) ? `<span class="tags"><span class="tag new">${T('Edited, not saved')}</span></span>` : '';
    const rows = steps.get(f).map((s,i) => {
      const id = esc(f+'/'+s.id), name = esc(s.title);
      let note = '';
      if (s.calls) {
        const first = steps.get(s.calls)?.[0];
        const wait = T(s.wait?'waits for the result':'does not wait');
        if (first) {
          const target = models[s.calls].title+' · '+first.title;
          const label = esc(T('→ {0} ({1})',target,wait));
          links.push(`<button class="hand" data-act="goto" data-arg="${esc(s.calls+'/'+first.id)}" data-source="${id}" style="--row:${2*i+3}" title="${label}" aria-label="${label}"><span class="short">${wait} ↗</span><span class="full">${label}</span></button>`);
        } else {
          const missing = esc(T('{0} (not included here)',s.calls));
          note = `<div class="missing" title="${missing}">${missing}</div>`;
        }
      }
      if (!i && sources.has(f)) {
        const from = esc(T('from')+' '+sources.get(f).join(T(', ')));
        note += `<div class="incoming" title="${from}">${from}</div>`;
      }
      return `<div style="grid-row:${2*i+2}"><button class="fstep${s.ask?' asks':''}${s.calls?' call':''}" data-act="goto" data-arg="${id}" title="${name}"><span class="num">${i+1}</span><span class="fname">${name}</span>${s.ask?'<span class="ask">'+T('Asks you')+'</span>':''}</button>${note}</div>`;
    });
    return `<section class="fbox">${tag}<h2><button class="fcard" data-act="flow" data-arg="${esc(f)}" title="${title}"><span class="fname">${title}</span><span class="dim" aria-hidden="true">›</span></button></h2>${rows.join('')}${links.join('')}</section>`;
  }
  return `<div class="flows">${columns.map(col => '<div class="fcol">'+col.map(box).join('')+'</div>').join('')}<svg></svg></div>`;
}

export function layoutWorkflows(map) {
  const columns = [...map.querySelectorAll('.fcol')];
  const steps = new Map([...map.querySelectorAll('.fstep')].map(el => [el.dataset.arg,el]));
  const column = el => columns.indexOf(el.closest('.fcol'));
  const svg = map.querySelector('svg');
  map.classList.remove('mapped','tracing');
  svg.replaceChildren();
  for (const el of map.querySelectorAll('.hot')) el.classList.remove('hot');
  if (map.parentElement.clientWidth <= 760) return;
  map.classList.add('mapped');
  // Each gutter reserves the two label strips and a lane per destination between them.
  const gaps = columns.map(() => ({left:0,right:0,lanes:new Set()}));
  const ports = new Map();
  let bypass = 0;
  const edges = [...map.querySelectorAll('.hand')].map(label => {
    const source = steps.get(label.dataset.source), target = steps.get(label.dataset.arg);
    const a = column(source), b = column(target), right = a <= b;
    const start = gaps[right?a:a-1], end = gaps[a<b?b-1:b];
    const side = right?'left':'right';
    start[side] = Math.max(start[side],label.offsetWidth);
    start.lanes.add(target);
    end.lanes.add(target);
    ports.set(source,start);
    return {source,target,label,right,start,end,over:start===end?0:++bypass};
  });
  for (const [i,gap] of gaps.entries()) {
    const width = Math.max(i<columns.length-1?172:0,gap.lanes.size?gap.left+gap.right+12*gap.lanes.size+8:0);
    columns[i].style.setProperty('--gutter',width+'px');
  }
  map.style.setProperty('--over',bypass*12+'px');
  if (map.offsetWidth+28 > map.parentElement.clientWidth) {
    map.classList.remove('mapped');
    return;
  }
  const origin = map.getBoundingClientRect();
  for (const [i,gap] of gaps.entries()) {
    const first = columns[i].getBoundingClientRect().right-origin.left+gap.left+10;
    gap.x = new Map([...gap.lanes].map((key,j) => [key,first+j*12]));
  }
  const shared = new Set(edges.filter(e => ports.get(e.target)===e.end).map(e => e.target));
  const groups = new Map();
  for (const {source,target,label,right,start,end,over} of edges) {
    const a = source.getBoundingClientRect(), b = target.getBoundingClientRect();
    const sign = right?1:-1;
    const y = a.top+a.height/2-origin.top+(shared.has(source) ? 6 : 0);
    const x = (right?a.right:a.left)-origin.left+sign*(7+label.offsetWidth);
    const tx = (column(source)<column(target)?b.left:b.right)-origin.left;
    const ty = b.top+b.height/2-origin.top+(ports.get(target)===end?-13:right?-6:7);
    label.classList.toggle('reverse',!right);
    label.style.top = (y+origin.top-label.parentElement.getBoundingClientRect().top-1)+'px';
    const across = over ? `V${over*12}H${end.x.get(target)}` : '';
    const d = `M${x} ${y}H${start.x.get(target)}${across}V${ty}H${tx}`;
    if (!groups.has(target)) groups.set(target,[]);
    groups.get(target).push({d,source,target,label});
  }
  svg.innerHTML = '<defs><marker id="handoff" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8z"/></marker></defs>';
  const routes = [];
  for (const group of groups.values()) {
    const paths = group.map(({d}) => `<path d="${d}"/>`).join('');
    svg.insertAdjacentHTML('beforeend',`<g class="halo">${paths}</g><g class="routes">${paths}</g><g class="hits">${paths}</g>`);
    const hits = svg.lastElementChild;
    group.forEach((edge,i) => {
      edge.path = hits.previousElementSibling.children[i];
      const hit = edge.hit = hits.children[i];
      hit.setAttribute('tabindex','0');
      hit.setAttribute('role','img');
      hit.setAttribute('aria-label',edge.source.title+' '+edge.label.title);
      routes.push(edge);
    });
  }
  traceRoutes(map,svg,routes,groups);
}

function traceRoutes(map,svg,routes,groups) {
  const touching = new Map();
  for (const edge of routes) {
    for (const el of [edge.source,edge.target,edge.label,edge.hit]) {
      if (!touching.has(el)) touching.set(el,new Set());
      touching.get(el).add(edge);
    }
  }
  let active = new Set(), focused;
  function show(next = new Set()) {
    if (!map.classList.contains('mapped') || (next.size===active.size && [...next].every(e => active.has(e)))) return;
    for (const edge of active) {
      for (const el of [edge.path,edge.label,edge.source,edge.target]) el.classList.remove('hot');
    }
    for (const edge of next) {
      for (const el of [edge.path,edge.label,edge.source,edge.target]) el.classList.add('hot');
    }
    active = next;
    map.classList.toggle('tracing',active.size>0);
  }
  for (const [el,edges] of touching) {
    el.onfocus = () => { focused = edges; show(edges); };
    el.onblur = () => { focused = undefined; show(); };
    if (el.matches(':focus')) el.onfocus();
  }
  map.onpointermove = map.onpointerover = event => {
    const el = event.target.closest('button,path');
    const edges = touching.get(el);
    if (!el?.matches('.hits path')) return show(edges ?? focused);
    // A shared trunk sends the pointer event to only the topmost stroke.
    const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const group = groups.get([...edges][0].target);
    show(new Set(group.filter(edge => edge.hit.isPointInStroke(point))));
  };
  map.onpointerleave = () => show(focused);
}
