// 全圖 / 聚焦 / 前置路徑 on the product's own chrome.
// Data comes from data.js (fictional: an invented rocket programme and a generated 40-card map).
const TOKENS = (new URLSearchParams(location.search).get('s') ?? window.TT_DEFAULT_SCENARIO ?? '').split('|').filter(Boolean)
  .map(x => { const i = x.indexOf(':'); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)]; });
const DS = (TOKENS.find(t => t[0] === 'data') || [0, 'demo'])[1];
const D = window.TT_DATA[DS];

// ---------- data ----------
const TYPE = { star:['','星'], outcome:['◎','成果'], bet:['▣','下注'], slice:['○','切片'] };
const CHILD_TYPE = { outcome:'bet', bet:'slice' };
const cards = { star:{t:D.model.title, k:'star'} };
D.model.cards.forEach(c => cards[c.id] = {t:c.text, k:c.type, raw:c.state});
D.model.placements.forEach(p => { if (cards[p.card] && !cards[p.card].p) { cards[p.card].p = p.board; cards[p.card].r = p.rank; } });
const kidsOf = {}; Object.keys(cards).forEach(id => { const p = cards[id].p; if (p) (kidsOf[p] = kidsOf[p] || []).push(id); });
Object.values(kidsOf).forEach(l => l.sort((a,b) => cards[a].r - cards[b].r || (a < b ? -1 : 1)));
const kids = id => kidsOf[id] || [];
const sub = id => [id, ...kids(id).flatMap(sub)];
const order = sub('star');
let deps = D.model.dependencies.map(d => [d.blocker, d.blocked]);
// The product's four states (lib cardStatus): a parent rolls its children up.
const ST = { todo:['#eceef0','尚未開始'], wip:['#bcc8e0','進行中'], waiting:['#e0b56a','等你確認'], done:['#a6c4b7','完成'] };
const leaf = id => kids(id).length === 0;
const state = id => { if (!leaf(id)) { const ks = kids(id).map(state); return ks.every(s => s==='done') ? 'done' : ks.includes('waiting') ? 'waiting' : ks.some(s => s!=='todo') ? 'wip' : 'todo'; }
  const s = cards[id].raw; return s==='done'||s==='person-observed' ? 'done' : s==='waiting'||s==='agent-observed' ? 'waiting' : s==='in-progress' ? 'wip' : 'todo'; };
const anc = id => { const a=[]; let p=cards[id].p; while(p){a.unshift(p);p=cards[p].p;} return a; };
const blockersOf = id => deps.filter(d=>d[1]===id).map(d=>d[0]);
const blocksOf = id => deps.filter(d=>d[0]===id).map(d=>d[1]);
const waitsFor = id => { const seen=new Set(), q=[id]; while(q.length) blockersOf(q.shift()).forEach(b=>{ if(!seen.has(b)){ seen.add(b); q.push(b); } }); return seen; }; // every card it waits for, direct or not
const isBlocked = id => state(id)!=='done' && blockersOf(id).some(b=>state(b)!=='done');
// childless cards only: a bet whose slices are all blocked would otherwise read 可直接做
const startable = id => leaf(id) && state(id)==='todo' && !isBlocked(id);
const rid = v => cards[v] ? v : order.find(i => i.replace(/^card-/,'').startsWith(v)) || v;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- product markup pieces ----------
const SVG = d => `<svg class="map-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  home: SVG('<path d="M3 10.5 12 3l9 7.5"></path><path d="M5 9.5V20h14V9.5"></path><path d="M9.5 20v-6h5v6"></path>'),
  close: SVG('<path d="M6 6l12 12M18 6 6 18"></path>'),
  add: SVG('<path d="M12 5v14M5 12h14"></path>'),
  more: SVG('<circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"></circle><circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none"></circle>'),
  board: SVG('<rect x="3" y="4" width="18" height="14" rx="2"></rect><path d="M9 14l6-6"></path><path d="M11 8h4v4"></path>'),
  detail: SVG('<rect x="4" y="4" width="16" height="16" rx="2"></rect><path d="M14 4v16M8 9h3M8 13h3"></path>'),
  order: SVG('<path d="m7 15 5 5 5-5"></path><path d="m7 9 5-5 5 5"></path>'),
  schedule: SVG('<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M8 3v4M16 3v4M3 10h18"></path>'),
  workload: SVG('<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>'),
  parents: SVG('<circle cx="12" cy="5" r="2.5"></circle><circle cx="6" cy="19" r="2.5"></circle><circle cx="18" cy="19" r="2.5"></circle><path d="M12 7.5V12M6 16.5V14a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2.5"></path>'),
  text: SVG('<path d="M5 6h14M12 6v13"></path>'),
  focus: SVG('<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"></path><circle cx="12" cy="12" r="2.5"></circle>'),
  path: SVG('<circle cx="5" cy="18" r="2"></circle><circle cx="19" cy="6" r="2"></circle><path d="M7 18h4a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3"></path>'),
  list: SVG('<path d="M8 6h13M8 12h13M8 18h13"></path><circle cx="4" cy="6" r="1"></circle><circle cx="4" cy="12" r="1"></circle><circle cx="4" cy="18" r="1"></circle>'),
  tree: SVG('<rect x="9" y="3" width="6" height="5" rx="1"></rect><rect x="3" y="16" width="6" height="5" rx="1"></rect><rect x="15" y="16" width="6" height="5" rx="1"></rect><path d="M12 8v4M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2"></path>'),
  canvas: SVG('<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M3 9h18"></path>')
};
const typeIcon = k => `<span class="map-icon map-type-icon" data-map-icon="${k}" data-layer="${k}" aria-hidden="true">${TYPE[k][0]}</span>`;
const typeBadge = (k, cls) => `<span class="map-type-badge ${cls}" data-type="${k}">${typeIcon(k)}<span>${TYPE[k][1]}</span></span>`;
const segments = id => (leaf(id)?[id]:kids(id)).map(c=>({color:ST[state(c)][0], title:`${cards[c].t}: ${ST[state(c)][1]}`}));
function ring(id){ const seg=segments(id), len=1000/seg.length;
  return `<svg class="map-status-ring" viewBox="0 0 200 136" aria-label="${esc(seg.map(s=>s.title).join(', '))}">${seg.map((s,i)=>`<rect x="1" y="1" width="198" height="134" rx="10" fill="none" stroke="${s.color}" stroke-width="2" pathLength="1000" stroke-dasharray="${seg.length>1?(len-4.6).toFixed(1):1000} 1000" stroke-dashoffset="${-i*len}"><title>${esc(s.title)}</title></rect>`).join('')}</svg>`; }
const statusBar = id => `<span class="map-status-bar">${segments(id).map(s=>`<span title="${esc(s.title)}" style="background:${s.color}"></span>`).join('')}</span>`;
// The word chips (the product's map-tag): state, 受阻, 可直接做.
const stateTag = id => { const s=state(id); return s==='todo' ? '' : `<span class="map-tag" data-tone="${s}">${ST[s][1]}</span>`; };
const blockedTag = id => isBlocked(id) ? `<span class="map-tag" data-tone="blocked" title="有未完成的前置卡">受阻</span>` : '';
const startTag = id => startable(id) ? `<span class="map-tag" data-tone="accent" title="前置都完成，還沒開始">可直接做</span>` : '';
const chips = id => stateTag(id) + blockedTag(id) + startTag(id);
const targetTag = id => S.mode==='path' && S.targets.includes(id) ? '<span class="map-tag" data-tone="target">目標</span>' : '';

function cardHTML(id){ const c=cards[id]; const compact = S.view==='tree';
  if(id==='star') return compact ? `<div class="tt-cstar">${IC.home}<strong title="${esc(c.t)}">${esc(c.t)}</strong></div>`
    : `<div class="ia-mindmap-root"><div class="ia-mindmap-root-head">${IC.home}<span>星</span></div><strong class="ia-mindmap-root-title" title="${esc(c.t)}">${esc(c.t)}</strong></div>`;
  const sel = S.sel===id ? ' data-selected="true"' : '', fade = look[id]==='faded' ? ' data-search-match="false"' : '';
  const marks = chips(id);
  if(compact) return `<div class="tt-cc" data-type="${c.k}" data-map-card="${id}"${sel}${fade}>
    <div class="tt-cc-title">${typeIcon(c.k)}<span title="${esc(c.t)}">${esc(c.t)}</span></div>
    <div class="tt-cc-foot">${targetTag(id)}${marks}<span class="ia-canvas-rank" aria-label="優先順位 ${c.r}">#${c.r}</span></div></div>`;
  return `<div class="ia-canvas-card" data-type="${c.k}" data-map-card="${id}"${sel}${fade}>${ring(id)}
    <div class="ia-canvas-card-head">${typeBadge(c.k,'ia-canvas-type')}<div class="ia-canvas-card-head-meta">${S.view==='tree'?targetTag(id):''}<span class="ia-canvas-rank" aria-label="優先順位 ${c.r}">#${c.r}</span></div></div>
    <strong class="ia-canvas-title" title="${esc(c.t)}">${esc(c.t)}</strong>
    <span class="product-map-card-plan" title="${TYPE[c.k][1]}尚未設定胃口">未設胃口</span>
    ${marks?`<div class="ia-canvas-card-foot">${marks}</div>`:''}</div>`; }

// ---------- geometry ----------
// The 白板 keeps the product's 200x136 card. 全圖 has one arrangement (精簡): a card whose children are all
// childless stacks them under itself. Zoom scales it and never rearranges it.
const CW=200, CH=136, SW=160, SH=60, PAD=32, GH=64;
const CCH=62, CGAP=40, CSTACK=10, CINDENT=14, CLEVEL=30, CSW=200, CSH=36, CMIN=156, CMAX=248;
const ZMIN=1, ZMAX=1.6; // at 100% a title is 12px and a chip 11px; 全圖 never draws smaller, a larger map pans
function compactTidy(root, cw){ const pos={}; let col=0; const step=cw+CGAP;
  const hOf=id=>id==='star'?CSH:CCH, wOf=id=>id==='star'?CSW:cw;
  const walk=(id,y)=>{ const ks=kids(id), h=hOf(id);
    if(!ks.length){ pos[id]={x:col*step, y, w:wOf(id), h, col}; col++; return; }
    if(ks.every(leaf)){ pos[id]={x:col*step, y, w:wOf(id), h, col}; let y2=y+h+14;
      ks.forEach(k=>{ pos[k]={x:col*step+CINDENT, y:y2, w:cw-CINDENT, h:CCH, col, stacked:id}; y2+=CCH+CSTACK; }); col++; return; }
    ks.forEach(k=>walk(k, y+h+CLEVEL)); const a=pos[ks[0]], b=pos[ks[ks.length-1]];
    pos[id]={x:(a.x+b.x+b.w)/2-wOf(id)/2, y, w:wOf(id), h, col:a.col}; };
  walk(root,0); return {pos, cols:col}; }
const countCols = root => { let n=0; const w=id=>{ const ks=kids(id); if(!ks.length||ks.every(leaf)) n++; else ks.forEach(w); }; w(root); return n; };

// ---------- state ----------
let S = {view:'tree', mode:'tree', focus:null, hist:[], targets:[], sel:null, panel:'list', zoom:1, ox:0, sideOff:false, dep:null, ret:null};
let prevView = null, look = {}, listOpen = false, expanded = new Set(), hover = null, arrived = false;
const snap = () => { const {_P, ...rest}=S; return JSON.parse(JSON.stringify(rest)); };

// ---------- layer elements ----------
const layer = $('layer'), stage = $('stage'), world = $('world'), room = $('room');
const els = {};
order.forEach(id=>{ const d=document.createElement('div'); d.className='tt-node'; d.dataset.id=id; d.setAttribute('data-dc-id','card-'+id);
  d.addEventListener('click',e=>{ e.stopPropagation(); onCardClick(id,e); }); d.addEventListener('mouseenter',()=>{ hover=id; highlight(); }); d.addEventListener('mouseleave',e=>{ if(e.relatedTarget===linkH) return; hover=null; highlight(); });
  d.addEventListener('contextmenu',e=>{ e.preventDefault(); if(id!=='star') openMenu(id,e.clientX,e.clientY); });
  layer.appendChild(d); els[id]=d; });
const bar = document.createElement('div'); bar.className='product-map-card-actions map-shared-surface tt-node-bar'; bar.setAttribute('data-dc-id','card-actions'); bar.hidden=true;
bar.addEventListener('click',e=>e.stopPropagation()); layer.appendChild(bar);
const side = document.createElement('aside'); side.className='map-panel product-map-detail'; side.id='side'; side.setAttribute('data-dc-id','side'); side.setAttribute('aria-label','卡片詳情');
side.addEventListener('click',e=>{ if(S.dep && !e.target.closest('.map-detail-pill-anchor')){ S.dep=null; renderSide(); } });
stage.addEventListener('click',()=>{ if(S.sel){ S.sel=null; S.dep=null; if(S.mode==='path') S.panel='list'; render(); } });

// ---------- 前置路徑: lib prerequisites() ported line for line (ranking B) ----------
function computePath(targets){
  const dist={}, reach={};
  [...new Set(targets)].forEach(t=>{ if(!cards[t]) return; const seen={[t]:0}, q=[t];
    for(let i=0;i<q.length;i++){ const at=q[i]; [...kids(at), ...blockersOf(at)].forEach(n=>{ if(seen[n]===undefined){ seen[n]=seen[at]+1; q.push(n); } }); }
    Object.entries(seen).forEach(([c,d])=>{ (reach[c]=reach[c]||new Set()).add(t); dist[c]=Math.min(dist[c]??Infinity,d); }); });
  const reached=Object.keys(reach), leaves=reached.filter(c=>!targets.includes(c)&&leaf(c));
  const entry=id=>({card:id, targetsReached:reach[id].size, distance:dist[id], startable:(state(id)==='todo'||state(id)==='wip')&&!isBlocked(id)});
  const name=id=>cards[id].t;
  // Ruling of 2026-12-09: most targets first; a card comes before every card that waits for it; then startable, distance, name.
  // The lib (PR 137 branch) still sorts without the second key; task 4 changes it there.
  const pool=leaves.filter(c=>state(c)!=='done').map(entry).sort((a,b)=> b.targetsReached-a.targetsReached || Number(b.startable)-Number(a.startable) || a.distance-b.distance || cmp(name(a.card),name(b.card)) || cmp(a.card,b.card));
  const ranked=[]; while(pool.length){ const left=new Set(pool.map(e=>e.card)); const i=pool.findIndex(e=>![...waitsFor(e.card)].some(b=>left.has(b))); ranked.push(...pool.splice(Math.max(i,0),1)); }
  const done=leaves.filter(c=>state(c)==='done').map(entry).sort((a,b)=> a.distance-b.distance || cmp(name(a.card),name(b.card)) || cmp(a.card,b.card));
  const pathC=reached.filter(c=>!leaf(c)&&!targets.includes(c));
  const ctx=new Set(); reached.forEach(c=>anc(c).forEach(a=>{ if(!reach[a]) ctx.add(a); }));
  return {reach, dist, ranked, done, work:ranked.map(e=>e.card), doneC:done.map(e=>e.card), path:pathC, ctx:[...ctx], reached};
}
// Check against what the lib printed for the recorded target sets: the same rows with the same three numbers (the order is the
// new ruling's, so it is not compared), the same done list; and no row above a row it waits for.
const byCard = l => JSON.stringify([...l].sort((a,b)=>cmp(a.card,b.card)));
window.TT_MISMATCH = D.paths.filter(p=>{ const mine=computePath(p.targets); return byCard(mine.ranked)!==byCard(p.ranked) || JSON.stringify(mine.done)!==JSON.stringify(p.done); }).map(p=>p.targets);
window.TT_ORDER_BAD = D.paths.filter(p=>{ const r=computePath(p.targets).work; return r.some((c,i)=>r.slice(i+1).some(later=>waitsFor(c).has(later))); }).map(p=>p.targets);
if(window.TT_MISMATCH.length) console.error('ranked rows differ from lib for', window.TT_MISMATCH);
if(window.TT_ORDER_BAD.length) console.error('a row sits above a row it waits for', window.TT_ORDER_BAD);

// ---------- what the panels cover ----------
const coverL = () => listOpen ? $('outline').getBoundingClientRect().width : 0;
const coverR = () => side.isConnected ? side.getBoundingClientRect().width : 0;
const clearW = () => room.clientWidth - coverL() - coverR();

// ---------- render ----------
let ghostEls=[], lineTimer=null, lastSig='', instant=true, P2={};
function layout(){
  if(S.view==='board'){ const pos={star:{x:24,y:32,w:SW,h:SH}}; kids('star').forEach((k,i)=>pos[k]={x:246,y:18+i*(CH+24),w:CW,h:CH}); return {pos, shown:['star',...kids('star')], lanes:null}; }
  if(S.mode==='focus'){ const r=S.focus, F=D.focus[r], inside=new Set(sub(r));
    const liveL=[...new Set(deps.filter(([f,t])=>inside.has(t)&&!inside.has(f)).map(d=>d[0]))], liveR=[...new Set(deps.filter(([f,t])=>inside.has(f)&&!inside.has(t)).map(d=>d[1]))];
    const t = compactTidy(r, CMAX).pos;
    const minX=Math.min(...Object.values(t).map(p=>p.x)), maxR=Math.max(...Object.values(t).map(p=>p.x+p.w));
    const gap = 96, shift=(liveL.length ? 12+CW+gap : 24)-minX, pos={};
    Object.entries(t).forEach(([id,p])=>pos[id]={...p, x:p.x+shift, y:p.y+50});
    return {pos, shown:[...inside], lanes:{left:liveL, right:liveR, LX:liveL.length?12:null, RX:maxR+shift+gap, owners:F?F.owners.length?['star',...F.owners]:['star']:anc(r), top:50}}; }
  const cols=countCols('star'); const cw=Math.max(CMIN, Math.min(CMAX, Math.floor((S.fitW||clearW())-2*PAD+CGAP)/cols-CGAP|0));
  return {pos:compactTidy('star', cw).pos, shown:[...order], lanes:null};
}
function render(){
  ghostEls.forEach(g=>g.remove()); ghostEls=[];
  const svg=$('lines'); look={};
  renderSideOnly(); // the panel first, so the layout knows what is covered
  if(!arrived && S.view==='tree'){ arrived=true; fitChoose(); }
  let {pos, shown, lanes} = layout();
  if(Object.keys(pos).some(k=>pos[k].x<0)){ const m=Math.min(...Object.values(pos).map(p=>p.x)); Object.values(pos).forEach(p=>p.x-=m); }
  if(S.view==='tree' && S.mode==='focus') shown.forEach(id=>look[id]= id===S.focus?'focus':'');
  if(S.view==='tree' && S.mode==='path'){ const P=computePath(S.targets); S._P=P;
    order.forEach(id=>{ look[id]= S.targets.includes(id)?'target':P.work.includes(id)?'work':P.path.includes(id)?'path':P.doneC.includes(id)?'donec':P.ctx.includes(id)?'ctx':'faded'; }); }
  const sig=JSON.stringify([shown, pos]); const moved = sig!==lastSig; lastSig=sig;
  layer.classList.toggle('tt-still', instant || !moved);
  stage.classList.toggle('tt-board', S.view==='board');
  syncChrome();
  order.forEach(id=>{ const el=els[id];
    if(!shown.includes(id)){ el.hidden=true; el.dataset.selected='false'; return; }
    el.hidden=false; el.dataset.look=look[id]||''; el.dataset.selected=String(S.sel===id); el.dataset.stacked=String(!!pos[id].stacked); el.innerHTML=cardHTML(id);
    el.style.left=pos[id].x+'px'; el.style.top=pos[id].y+'px'; el.style.width=pos[id].w+'px'; });
  P2={...pos};
  if(lanes) drawLanes(lanes, pos, P2);
  const z = S.view==='board' ? 1 : S.zoom;
  const W=Math.max(...Object.values(P2).map(p=>p.x+p.w))+PAD, H=Math.max(...Object.values(P2).map(p=>p.y+p.h))+150;
  S._W=W; S._H=H; S._z=z;
  const ox = S.view==='board' ? 0 : S.mode==='focus' ? coverL()+12 : S.ox;
  world.style.zoom=z; world.style.setProperty('--z', z); world.style.marginLeft=ox+'px';
  world.style.width=(W+(coverR()+coverL()+80)/z)+'px'; world.style.height=H+'px';
  svg.setAttribute('width',W); svg.setAttribute('height',H);
  $('zlabel').textContent = Math.round(z*100)+'%';
  // card action bar: on a 白板 as today. 全圖 has none (stacked cards leave no free band); the panel and the right-click menu carry the actions.
  if(S.view==='board' && S.sel && shown.includes(S.sel) && S.sel!=='star'){ const p=pos[S.sel];
    bar.innerHTML=`<button type="button" class="map-control map-control-sm" onclick="legacy('開啟白板')">${IC.board}開啟白板</button><button type="button" class="map-control map-control-sm" onclick="showSide()">${IC.detail}詳情</button><button type="button" class="map-control map-control-sm" aria-label="卡片操作" onclick="openMenuAt('${S.sel}',this)">${IC.more}</button>`;
    bar.hidden=false; bar.style.left=(p.x+p.w/2)+'px'; bar.style.top=(p.y+p.h-3)+'px';
  } else bar.hidden=true;
  placeHandle();
  const lit = S.view==='tree'&&S.mode==='path' ? new Set(S._P.reached) : null;
  clearTimeout(lineTimer);
  const paint=()=>{ svg.innerHTML=drawLines(P2, shown, lit, lanes); svg.style.opacity=1; highlight(); };
  if(instant || !moved || matchMedia('(prefers-reduced-motion: reduce)').matches) paint(); else { svg.style.opacity=0; lineTimer=setTimeout(paint, 300); }
}

function drawLanes(lanes, pos, P2){
  const F=pos[S.focus];
  const crumbs=document.createElement('div'); crumbs.className='tt-crumbs'; crumbs.setAttribute('data-dc-id','owners'); crumbs.style.left=F.x+'px'; crumbs.style.top='0px';
  const own=lanes.owners; const chipsL = own.length>4 ? [own[0], null, ...own.slice(-2)] : own;
  crumbs.innerHTML='所屬：'+chipsL.map((o,i)=>`${i?'<span class="map-breadcrumb-sep">›</span>':''}${o?`<button type="button" class="map-control map-control-sm" data-o="${o}" title="${esc(cards[o].t)}（點一下改聚焦它）">${o==='star'?IC.home:typeIcon(cards[o].k)}<span>${esc(cards[o].t)}</span></button>`:'…'}`).join('');
  crumbs.querySelectorAll('button').forEach(b=>b.onclick=e=>{ e.stopPropagation(); refocus(b.dataset.o); }); layer.appendChild(crumbs); ghostEls.push(crumbs);
  const inside=new Set(sub(S.focus));
  const placeLane=(list, x, sideKey)=>{ if(!list.length||x===null) return;
    const anchorY=id=>Math.min(...deps.filter(([f,t])=> sideKey==='L'? (f===id&&inside.has(t)) : (t===id&&inside.has(f))).map(l=>pos[sideKey==='L'?l[1]:l[0]].y));
    const sorted=[...list].sort((a,b)=>anchorY(a)-anchorY(b) || cmp(a,b)); const showN=sorted.slice(0,5), more=sorted.length-5;
    const hOf=id=> GH + (sideKey==='R' && blockersOf(id).some(b=>!inside.has(b)) ? 20 : 0);
    const top=lanes.top-10; let y=top+32;
    const lane=document.createElement('div'); lane.className='tt-lane'; lane.setAttribute('data-dc-id', sideKey==='L'?'lane-blockers':'lane-blocked'); lane.style.left=(x-12)+'px'; lane.style.top=top+'px'; lane.style.width=(CW+24)+'px';
    lane.textContent= sideKey==='L'?'阻擋子樹的卡':'被子樹阻擋的卡'; layer.appendChild(lane); ghostEls.push(lane);
    showN.forEach(id=>{ const g=document.createElement('div'); g.className='tt-lane-card'; g.setAttribute('data-dc-id','lane-card-'+id); g.style.left=x+'px'; g.style.top=y+'px'; g.style.height=hOf(id)+'px';
      const others = sideKey==='R' ? new Set(blockersOf(id).filter(b=>!inside.has(b))).size : 0;
      g.innerHTML=`<div class="tt-lane-head">${typeIcon(cards[id].k)}<strong title="${esc(cards[id].t)}">${esc(cards[id].t)}</strong><span class="tt-go" aria-hidden="true">↗</span></div><div class="tt-lane-foot">${chips(id)||'<span class="tt-loc">尚未開始</span>'}</div>${others?`<div class="tt-loc">另有 ${others} 張阻擋</div>`:''}`;
      g.title='改聚焦「'+cards[id].t+'」'; g.onclick=e=>{ e.stopPropagation(); refocus(id); }; layer.appendChild(g); ghostEls.push(g); P2['g'+sideKey+id]={x, y, w:CW, h:hOf(id)}; y+=hOf(id)+16; });
    if(more>0){ const g=document.createElement('div'); g.className='tt-lane-card more'; g.style.left=x+'px'; g.style.top=y+'px'; g.textContent=`還有 ${more} 張卡`; layer.appendChild(g); ghostEls.push(g); P2['m'+sideKey]={x,y,w:CW,h:60}; y+=76; }
    lane.style.height=Math.max(y-top, 120)+'px';
  };
  placeLane(lanes.left, lanes.LX, 'L'); placeLane(lanes.right, lanes.RX, 'R');
}

// a rounded orthogonal path through points
function poly(pts, r=6){ let d=`M${pts[0][0]},${pts[0][1]}`;
  for(let i=1;i<pts.length-1;i++){ const [x0,y0]=pts[i-1],[x1,y1]=pts[i],[x2,y2]=pts[i+1];
    const l1=Math.hypot(x1-x0,y1-y0), l2=Math.hypot(x2-x1,y2-y1), k=Math.min(r,l1/2,l2/2); if(!k){ d+=` L${x1},${y1}`; continue; }
    d+=` L${x1-(x1-x0)/l1*k},${y1-(y1-y0)/l1*k} Q${x1},${y1} ${x1+(x2-x1)/l2*k},${y1+(y2-y1)/l2*k}`; }
  const e=pts[pts.length-1]; return d+` L${e[0]},${e[1]}`; }

function drawLines(P, shown, lit, lanes){
  let s=`<defs><marker id="tt-arr" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="7.5" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z"/></marker></defs>`;
  const inS=id=>shown.includes(id)&&P[id];
  // containment
  shown.forEach(id=>{ const p=cards[id].p; if(!p||!inS(p)) return; const a=P[p], b=P[id];
    const on = lit && lit.has(id) && lit.has(p) && !(S._P.ctx.includes(p));
    let d;
    if(S.view==='board'){ const x1=a.x+a.w, y1=a.y+a.h/2, x2=b.x, y2=b.y+b.h/2, mx=(x1+x2)/2; d=`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`; }
    else if(b.stacked){ const x=a.x+7, y=b.y+b.h/2; d=`M ${x} ${a.y+a.h} V ${y-6} Q ${x} ${y} ${x+6} ${y} H ${b.x}`; }
    else { const x1=a.x+a.w/2, y1=a.y+a.h, x2=b.x+b.w/2, y2=b.y, my=(y1+y2)/2; d=`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`; }
    s+=`<path class="ia-mindmap-branch" data-lit="${!!on}" d="${d}"/>`; });
  if(S.view==='board') return s;
  // dependencies between shown cards; every end has its own anchor
  const live=deps.filter(([f,t])=>inS(f)&&inS(t));
  const outs=id=>live.filter(d=>d[0]===id).sort((a,b)=>P[a[1]].x-P[b[1]].x||P[a[1]].y-P[b[1]].y), ins=id=>live.filter(d=>d[1]===id).sort((a,b)=>P[a[0]].x-P[b[0]].x||P[a[0]].y-P[b[0]].y);
  const ends=([f,t])=>{ const a=P[f], b=P[t], o=outs(f), i=ins(t), ko=o.findIndex(d=>d[1]===t), ki=i.findIndex(d=>d[0]===f);
    return {a, b, ko, ki, no:o.length, ni:i.length, ya:a.y+a.h*(0.52+0.4*(ko+1)/(o.length+1)), yb:b.y+b.h*(0.08+0.4*(ki+1)/(i.length+1))}; };
  const laneOf=new Map(); { const used={};
    live.map(d=>({d, e:ends(d)})).filter(({e})=>e.a.col===e.b.col&&Math.abs(e.a.x+e.a.w-e.b.x-e.b.w)<2).sort((p,q)=>Math.abs(p.e.yb-p.e.ya)-Math.abs(q.e.yb-q.e.ya)).forEach(({d,e})=>{
      const lo=Math.min(e.ya,e.yb)-4, hi=Math.max(e.ya,e.yb)+4, col=used[e.a.col]=used[e.a.col]||[]; let n=0;
      while((col[n]||[]).some(([l,h])=>lo<h&&l<hi)) n++; (col[n]=col[n]||[]).push([lo,hi]); laneOf.set(d,n); }); }
  live.forEach((dep,n)=>{ const [f,t]=dep, {a,b,ya,yb}=ends(dep);
    const on = lit && lit.has(f) && lit.has(t); let d;
    const ar=a.x+a.w, br=b.x+b.w;
    if(laneOf.has(dep)){ const bx=ar+9+laneOf.get(dep)*7; d=poly([[ar,ya],[bx,ya],[bx,yb],[br+2,yb]], 5); }
    else { const ch=b.y-(b.stacked&&kids(b.stacked)[0]===t?7:CSTACK/2), gA=ar+27+(n%3)*4, gB=br+27+(n%3)*4; d=poly([[ar,ya],[gA,ya],[gA,ch],[gB,ch],[gB,yb],[br+2,yb]], 5); }
    s+=`<path class="tt-dep" data-lit="${!!on}" data-f="${f}" data-t="${t}" d="${d}" marker-end="url(#tt-arr)"/>`; });
  // lane arrows
  if(lanes){ const inside=new Set(sub(S.focus)); let n=0;
    const left=Math.min(...[...inside].map(i=>P[i].x)), right=Math.max(...[...inside].map(i=>P[i].x+P[i].w));
    deps.forEach(([f,t])=>{
      if(inside.has(f)&&!inside.has(t)&&P['gR'+t]){ const a=P[f], b=P['gR'+t], x=right+44+(n++)*6; s+=`<path class="tt-dep" data-f="${f}" data-t="${t}" d="${poly([[a.x+a.w,a.y+a.h*.72],[x,a.y+a.h*.72],[x,b.y+b.h/2],[b.x-3,b.y+b.h/2]])}" marker-end="url(#tt-arr)"/>`; }
      if(!inside.has(f)&&inside.has(t)&&P['gL'+f]){ const a=P['gL'+f], b=P[t], x=left-22-(n++)*6; s+=`<path class="tt-dep" data-f="${f}" data-t="${t}" d="${poly([[a.x+a.w,a.y+a.h/2],[x,a.y+a.h/2],[x,b.y+b.h*.3],[b.x-3,b.y+b.h*.3]])}" marker-end="url(#tt-arr)"/>`; } }); }
  return s;
}

// ---------- chrome that follows the state ----------
function syncChrome(){ renderBars(); renderOutline(); renderLegend();
  $('viewBoard').setAttribute('aria-pressed', String(S.view==='board')); $('viewTree').setAttribute('aria-pressed', String(S.view==='tree'));
  document.querySelectorAll('[data-board-only]').forEach(b=>b.hidden = S.view!=='board');
  document.querySelectorAll('[data-tree-only]').forEach(b=>b.hidden = S.view!=='tree'); syncShelfFocus();
  const crumbs=document.querySelector('.map-breadcrumbs'); crumbs.hidden = crumbs.previousElementSibling.hidden = S.view==='tree';
  $('zoomCards').hidden = S.view==='tree';
  const out=$('zoomOut'), floor = S.view==='tree' && S.zoom<=ZMIN; out.disabled=floor; out.title = floor ? '全圖最小是 100%：字不小於 11px，放不下就平移' : ''; }

// The shelf's 聚焦 acts on the selected card; the panel's 聚焦 button follows the same two rules.
function focusableSel(){ return S.view==='tree' && S.sel && S.sel!=='star' && !(S.mode==='focus' && S.sel===S.focus) ? S.sel : null; }
function syncShelfFocus(){ const b=$('shelfFocus'), tip=$('shelfFocusTip'); if(!b) return; const ok=!!focusableSel(), none=!(S.sel&&S.sel!=='star');
  b.disabled=!ok; tip.textContent = ok ? '聚焦（F）' : none ? '先選一張卡' : '已聚焦這張卡'; }
function focusSelected(){ const id=focusableSel(); if(id) enterFocus(id); }

function renderBars(){
  const mb=$('modebar');
  if(S.view!=='tree' || S.mode==='tree'){ mb.hidden=true; mb.innerHTML=''; return; }
  mb.hidden=false; const back=`<button type="button" class="map-control map-control-sm" data-dc-id="back-to-tree" title="回到全圖，選取和位置照舊（Esc）" onclick="toTree()">返回全圖</button>`;
  if(S.mode==='focus') mb.innerHTML=`<span class="tt-mode-label" data-dc-id="mode-label">聚焦</span>${back}<span class="map-pill tt-target" title="${esc(cards[S.focus].t)}"><span>${esc(cards[S.focus].t)}</span></span>${S.hist.length?`<button type="button" class="map-control map-control-sm" title="回到上一張聚焦的卡" onclick="stepBack()">上一步</button>`:''}`;
  else mb.innerHTML=`<span class="tt-mode-label" data-dc-id="mode-label">前置路徑</span>${back}${S.targets.map(t=>`<span class="map-pill tt-target" title="${esc(cards[t].t)}"><button type="button" class="tt-target-name" title="捲到這個目標：${esc(cards[t].t)}" onclick="reveal('${t}')">${esc(cards[t].t)}</button><button type="button" class="tt-target-x" onclick="removeTarget('${t}')" aria-label="移除目標" title="移除這個目標">✕</button></span>`).join('')}<button type="button" class="map-control map-control-sm" id="pickBtn" title="點一張卡加為目標；也可以 Shift＋點卡" onclick="pickMode()">${IC.add}加目標</button>`;
}

// ----- detail panel -----
function relRows(id, list, mine){ return list.length ? list.map(o=>`<div class="tt-rel-row"><button type="button" class="tt-link" title="${esc(cards[o].t)}" onclick="selectCard('${o}')">${esc(cards[o].t)}</button>${stateTag(o)}<button type="button" class="map-control map-control-ghost map-control-sm tt-rel-x" aria-label="移除這條相依" title="移除這條相依" onclick="${mine==='blocked'?`removeDep('${o}','${id}')`:`removeDep('${id}','${o}')`}">✕</button></div>`).join('') : `<div class="tt-rel-row"><span class="tt-empty">無</span></div>`; }
function depPopover(id){ const d=S.dep; if(!d||d.card!==id) return '';
  const err = d.err ? `<p role="alert" class="map-field-error" data-dc-id="deps-error">${d.err}</p>` : '';
  if(d.pick) return `<div class="map-popover map-shared-surface map-detail-popover" role="dialog" aria-label="新增相依" data-dc-id="deps-popover"><div class="tt-pop-picked">${typeIcon(cards[d.pick]?cards[d.pick].k:'slice')}<span>${esc(cards[d.pick]?cards[d.pick].t:d.pickName)}</span><button type="button" class="tt-link" onclick="depPick(null)">換一張</button></div>
    <div class="product-map-detail-parents tt-dir" role="group" aria-label="哪一張要先做完"><button type="button" class="map-control ia-parent-toggle" data-dc-id="dir-other-first" title="${esc(d.pickName||cards[d.pick].t)} 要先做完，這張等它" onclick="depCommit('blocked')"><span class="tt-dir-name">${esc(d.pickName||cards[d.pick].t)}</span><span>要先做完</span></button><button type="button" class="map-control ia-parent-toggle" data-dc-id="dir-this-first" title="這張要先做完，${esc(d.pickName||cards[d.pick].t)} 等這張" onclick="depCommit('blocks')"><span>這張要先做完</span></button></div>${err}</div>`;
  return `<div class="map-popover map-shared-surface map-detail-popover" role="dialog" aria-label="新增相依" data-dc-id="deps-popover"><input class="map-input" id="depq" aria-label="搜尋卡片" placeholder="搜尋卡片名稱…" type="text" value="${esc(d.q||'')}" oninput="depSearch(this.value)"><div class="tt-pop-list" id="deplist">${depListHTML(id)}</div>${err}</div>`; }
function depListHTML(id){ const q=(S.dep.q||'').toLowerCase(); const rel=new Set([id,...blockersOf(id),...blocksOf(id)]);
  const all=order.filter(i=>i!=='star'&&!rel.has(i)&&cards[i].t.toLowerCase().includes(q)); const hits=all.slice(0,6);
  return (hits.map(i=>`<button type="button" role="option" class="map-menu-item" onclick="depPick('${i}')"><span class="map-menu-item-label">${typeIcon(cards[i].k)}<span class="tt-pop-name">${esc(cards[i].t)}</span></span></button>`).join('') || '<div class="tt-none">找不到這張卡</div>') + (all.length>6?`<div class="tt-none">還有 ${all.length-6} 張，輸入以縮小</div>`:''); }
function detailHTML(id){ const c=cards[id]; const inFocus = S.mode==='focus'&&S.focus===id; const tree=S.view==='tree';
  const props = leaf(id)
    ? `<label>狀態 <select aria-label="狀態" onchange="legacy('狀態')">${['todo','wip','waiting','done'].map(k=>`<option ${state(id)===k?'selected':''}>${ST[k][1]}</option>`).join('')}</select></label>`
    : `<span class="map-status-summary">${ring(id)}</span>`;
  let subLine=''; if(inFocus){ const ins=new Set(sub(id)); const L=new Set(deps.filter(([f,t])=>ins.has(t)&&!ins.has(f)).map(d=>d[0])).size, R=new Set(deps.filter(([f,t])=>ins.has(f)&&!ins.has(t)).map(d=>d[1])).size;
    subLine=`<p class="tt-rel-sum" data-dc-id="deps-subtree">子樹：被 ${L} 張阻擋、阻擋 ${R} 張</p>`; }
  return `<header class="map-panel-header product-map-detail-header"><div class="map-panel-title"><div class="product-map-detail-meta">${typeBadge(c.k,'product-map-detail-type')}${chips(id)}</div></div><div class="map-panel-actions"><button type="button" class="map-control map-control-ghost map-control-icon" aria-label="關閉詳情" onclick="closeSide()">${IC.close}</button></div></header>
  ${S.mode==='path'&&tree?`<button type="button" class="tt-link tt-backlink" data-dc-id="back-to-path" onclick="backToList()">← 回到前置路徑</button>`:''}
  <button type="button" class="map-control map-control-ghost product-map-detail-title" onclick="legacy('編輯文字')">${esc(c.t)}</button>
  <section aria-label="屬性"><h3>屬性</h3>${props}<div class="product-map-detail-pills"><div class="map-detail-pill-anchor"><button type="button" class="map-pill map-pill-interactive" onclick="legacy('設定目標日')">${IC.schedule}設定目標日</button></div><div class="map-detail-pill-anchor"><button type="button" class="map-pill map-pill-interactive" onclick="legacy('設定胃口')">${IC.workload}設定胃口</button></div>${c.k==='bet'?`<div class="map-detail-pill-anchor"><button type="button" class="map-pill map-pill-interactive" onclick="legacy('所屬成果')">${IC.parents}所屬成果 · ${esc(cards[c.p].t)}</button></div>`:''}</div></section>
  <section aria-label="相依" data-dc-id="deps"><h3>相依</h3>${subLine}
    <div class="tt-rel" data-dc-id="deps-blocked-by"><span class="tt-rel-k">被阻擋</span><div>${relRows(id, blockersOf(id), 'blocked')}</div></div>
    <div class="tt-rel" data-dc-id="deps-blocks"><span class="tt-rel-k">阻擋</span><div>${relRows(id, blocksOf(id), 'blocks')}</div></div>
    <div class="product-map-detail-buttons"><div class="map-detail-pill-anchor"><button type="button" class="map-control map-control-sm" data-dc-id="deps-add" aria-expanded="${!!(S.dep&&S.dep.card===id)}" onclick="depOpen('${id}')">${IC.add}新增相依</button>${depPopover(id)}</div></div></section>
  ${tree?`<section aria-label="檢視" data-dc-id="view-actions"><h3>在全圖上看</h3><div class="product-map-detail-buttons" style="margin-top:0"><button type="button" class="map-control" onclick="enterFocus('${id}')" ${inFocus?'disabled title="已聚焦這張卡"':''}>${IC.focus}聚焦</button><button type="button" class="map-control" onclick="${S.mode==='path'?`toggleTarget('${id}')`:`enterPath(['${id}'])`}">${IC.path}${S.mode==='path'?(S.targets.includes(id)?'移除目標':'加為目標'):'前置路徑'}</button></div></section>`:''}`; }

// ----- ranked list -----
function pathListHTML(){ const P=S._P, multi=S.targets.length>1;
  const row=(e,i)=>{ const id=e.card;
    const tag = stateTag(id);
    const waits = isBlocked(id)? '・等：'+blockersOf(id).filter(b=>state(b)!=='done').map(b=>cards[b].t).join('、') : '';
    return `<button type="button" class="tt-rank" data-dc-id="rank-${id}" onclick="selectCard('${id}')"><span class="tt-rank-line"><span class="n">${i+1}</span>${typeIcon(cards[id].k)}<span class="name">${esc(cards[id].t)}</span></span><span class="tt-rank-tags">${tag}${blockedTag(id)}${startTag(id)}</span><small>${multi?`${e.targetsReached} 個目標在等它・`:''}離目標 ${e.distance} 步${esc(waits)}</small></button>`; };
  const first=P.ranked.find(e=>startable(e.card)), going=P.ranked.filter(e=>state(e.card)==='wip'), yours=P.ranked.filter(e=>state(e.card)==='waiting');
  const call = !P.ranked.length ? '' : (yours.length ? `<button type="button" class="tt-now yours" data-dc-id="now-yours" onclick="selectCard('${yours[0].card}')"><b>等你確認</b><span>${esc(cards[yours[0].card].t)}${yours.length>1?`，另有 ${yours.length-1} 張`:''}</span></button>` : '')
    + (first ? `<button type="button" class="tt-now" data-dc-id="now" onclick="selectCard('${first.card}')"><b>現在可以開始</b><span>${esc(cards[first.card].t)}</span></button>`
    : `<div class="tt-now none" data-dc-id="now"><b>現在沒有可以新開始的卡</b><span>${going.length?`進行中：${esc(going.map(e=>cards[e.card].t).join('、'))}`:'剩下的都在等別的卡'}</span></div>`);
  return `<header class="map-panel-header product-map-detail-header"><div class="map-panel-title"><strong>前置路徑</strong></div></header>
    <section aria-label="目標在等這些" style="border-top:0;padding-top:0"><h3>目標在等這些（${P.ranked.length}）</h3>${call}<div class="tt-hint tt-sort" data-dc-id="sort-rule" title="先看有幾個目標在等它；被等的卡一定排在等它的卡前面；其餘先排現在能做的，再看離目標幾步，最後依名稱">排序：等的目標多 → 被等的卡先 → 現在能做 → 步數 → 名稱</div>${P.ranked.length?P.ranked.map(row).join(''):'<p class="tt-empty">目標沒有在等任何卡。</p>'}</section>
    ${P.done.length?`<section aria-label="已完成的前置"><h3>已完成的前置（${P.done.length}）</h3>${P.done.map(e=>`<button type="button" class="tt-rank done" onclick="selectCard('${e.card}')"><span class="tt-rank-line">${typeIcon(cards[e.card].k)}<span class="name">${esc(cards[e.card].t)}</span></span><span class="tt-rank-tags">${stateTag(e.card)}</span></button>`).join('')}</section>`:''}`; }

function sideHTML(){
  if(S.sideOff) return null;
  if(S.view==='board') return S.sel&&S.sel!=='star' ? detailHTML(S.sel) : null;
  if(S.mode==='path'){ if(!S._P) S._P=computePath(S.targets); return S.panel==='detail'&&S.sel ? detailHTML(S.sel) : pathListHTML(); }
  const id = S.sel || (S.mode==='focus'?S.focus:null); return id&&id!=='star' ? detailHTML(id) : null;
}
function renderSideOnly(){ if(S.mode==='path') S._P=computePath(S.targets); const html=sideHTML(); if(html===null){ side.remove(); return; } side.innerHTML=html; if(!side.isConnected) room.appendChild(side); }
const renderSide = renderSideOnly;

function renderOutline(){
  const o=$('outline'); o.hidden=!listOpen; $('listBtn').setAttribute('aria-pressed', String(listOpen)); if(!listOpen) return;
  const row=(id,d)=>{ const c=cards[id], ks=kids(id), open=expanded.has(id), ct=CHILD_TYPE[c.k];
    return `<div class="tree-row" data-depth="${d}" data-layer="${c.k}"><div class="map-row probe-row" style="--ia-depth:${d}"${S.sel===id?' data-selected="true"':''}>
      <button type="button" class="map-control map-control-ghost map-control-sm product-map-drag-grip" title="拖曳排列，或按 ↑ / ↓ 調整順序" onclick="legacy('調整順序')">${IC.order}</button>
      ${ks.length?`<button type="button" class="map-control map-control-ghost map-control-sm probe-chevron" aria-label="${esc(c.t)}" aria-expanded="${open}" onclick="toggleRow('${id}')">${open?'▾':'▸'}</button>`:'<span class="probe-chevron"></span>'}
      <button type="button" class="product-map-outline-row${S.sel===id?' is-current':''}" onclick="jumpTo('${id}')">${typeIcon(c.k)}<span class="probe-row-text"><span class="name" title="${esc(c.t)}">${esc(c.t)}</span></span>${statusBar(id)}</button>
      ${ct?`<button type="button" class="map-control map-control-ghost map-control-sm product-map-row-action" title="新增 ${TYPE[ct][1]}" onclick="legacy('新增 ${TYPE[ct][1]}')">${IC.add}</button>`:''}
      <button type="button" class="map-control map-control-ghost map-control-sm product-map-row-action product-map-row-menu" title="卡片操作" onclick="openMenuAt('${id}',this)">${IC.more}</button>
    </div>${ks.length&&open?`<div class="probe-children">${ks.map(k=>row(k,d+1)).join('')}</div>`:''}</div>`; };
  $('outlineBody').innerHTML=kids('star').map(k=>row(k,0)).join('');
}
function toggleList(){ listOpen=!listOpen; render(); }
function toggleRow(id){ expanded.has(id)?expanded.delete(id):expanded.add(id); renderOutline(); }

function renderLegend(){
  const dot=k=>`<span><i class="map-legend-status" style="background:${ST[k][0]}"></i> ${ST[k][1]}</span>`;
  const product=`<div class="ia-legend-row"><span class="ia-legend-heading">類型</span><span>${typeIcon('outcome')}成果</span><span>${typeIcon('bet')}下注</span><span>${typeIcon('slice')}切片</span><span><span class="map-icon map-type-icon">↳</span>子切片</span></div>
    <div class="ia-legend-row"><span class="ia-legend-heading">卡框與徽章</span><span><i class="ia-legend-card-swatch${S.view==='tree'?' tt-sel':''}"></i> 白卡（${S.view==='tree'?'藍':'綠'}框為選取）</span><span><i class="ia-legend-frame-swatch"></i> <span class="map-icon map-type-icon">◇</span>里程碑框</span><span><span class="map-tag ia-legend-pill">#N</span> 優先順位</span><span><span class="map-tag ia-legend-pill">⧉ N</span> 共享父卡</span></div>
    <div class="ia-legend-row"><span class="ia-legend-heading">驗收狀態</span>${dot('todo')}${dot('wip')}${dot('waiting')}${dot('done')}</div>`;
  if(S.view==='board'){ $('legend').innerHTML=product; return; }
  const modeRow = S.mode==='focus'
    ? `<div class="ia-legend-row"><span class="ia-legend-heading">聚焦</span><span><i class="tt-legend-box lane"></i> 左欄的卡阻擋子樹，右欄的卡被子樹阻擋</span><span><i class="tt-legend-box out"></i> 點欄裡的卡或上方「所屬」改聚焦它</span></div>`
    : S.mode==='path'
    ? `<div class="ia-legend-row"><span class="ia-legend-heading">前置路徑</span><span><span class="map-tag" data-tone="target">目標</span> 你選的卡</span><span><i class="tt-legend-box work"></i> 目標在等的卡</span><span><i class="tt-legend-box path"></i> 目標底下的上層卡</span><span><i class="tt-legend-box ctx"></i> 目標所屬的上層</span><span><span class="map-tag" data-tone="done">完成</span> 做完的前置，不變淡</span><span><i class="tt-legend-box faded"></i> 變淡＝與目標無關</span><span>Shift＋點卡＝加或移除目標</span></div>` : '';
  $('legend').innerHTML=product+`<div class="ia-legend-row" data-dc-id="legend-lines"><span class="ia-legend-heading">連線與標記</span><span><i class="tt-legend-line"></i> 包含</span><span><i class="tt-legend-line dep"></i>▸ 相依，箭頭指向後做的卡</span><span><span class="map-tag" data-tone="blocked">受阻</span> 前置還沒做完</span><span><span class="map-tag" data-tone="accent">可直接做</span> 前置都做完、還沒開始</span><span><kbd class="tt-kbd">F</kbd> 選一張卡再按 F＝聚焦它（底部工具列的聚焦也是）</span>${S.mode!=='focus'?'<span><i class="tt-legend-handle"></i> 滑到卡上，右緣出現圓點：拖到另一張卡，那張卡要等這張</span>':''}</div>${modeRow}`;
}
function toggleLegend(e){ e&&e.stopPropagation(); const l=$('legend'); l.hidden=!l.hidden; $('legendBtn').setAttribute('aria-expanded', String(!l.hidden)); }
$('legend').addEventListener('click',e=>e.stopPropagation());

// ---------- actions ----------
function onCardClick(id,e){
  closeMenu();
  if(S.view==='tree' && (e.shiftKey || picking)){ picking=false; if(id==='star') return; toggleTarget(id); return; }
  if(id==='star') return;
  selectCard(id, true);
}
function toggleTarget(id){ const t=S.targets.includes(id)?S.targets.filter(x=>x!==id):[...(S.mode==='path'?S.targets:[]),id]; t.length?enterPath(t):toTree(); }
function selectCard(id, fromCanvas){ S.sel=id; S.sideOff=false; S.dep=null; if(S.mode==='path') S.panel='detail'; anc(id).forEach(a=>expanded.add(a)); render(); if(!fromCanvas) reveal(id); }
function jumpTo(id){ if(S.mode==='focus'&&!sub(S.focus).includes(id)){ S.mode='tree'; S.focus=null; S.hist=[]; } if(S.view==='board'&&cards[id].p!=='star') S.view='tree'; selectCard(id); }
function showSide(){ S.sideOff=false; if(S.mode==='path') S.panel='detail'; render(); }
function closeSide(){ if(S.mode==='path'&&S.panel==='detail'){ backToList(); return; } if(S.sel) S.sel=null; else S.sideOff=true; S.dep=null; render(); }
function backToList(){ S.panel='list'; S.sel=null; S.dep=null; render(); }
const keepReturn = () => { if(S.mode==='tree') S.ret={sel:S.sel, sl:stage.scrollLeft, st:stage.scrollTop}; };
function enterFocus(id){ if(id==='star'){ toTree(); return; } keepReturn(); if(S.mode==='focus'&&S.focus&&S.focus!==id) S.hist.push(S.focus); else if(S.mode!=='focus') S.hist=[]; S.view='tree'; S.mode='focus'; S.focus=id; S.targets=[]; S.sel=null; S.sideOff=false; S.dep=null; render(); stage.scrollTo({left:0,top:0}); }
function refocus(id){ enterFocus(id); }
function stepBack(){ if(!S.hist.length) return; S.focus=S.hist.pop(); S.sel=null; render(); }
function enterPath(t){ const fromFocus=S.mode==='focus'; keepReturn(); S.view='tree'; S.mode='path'; S.targets=t; S.panel='list'; S.sel=null; S.hist=[]; S.focus=null; S.sideOff=false; S.dep=null; render();
  if(fromFocus&&S.ret) stage.scrollTo({left:S.ret.sl, top:S.ret.st}); const hid=t.filter(x=>!inClear(x)); if(hid.length) reveal(hid[0]); }
function removeTarget(t){ const r=S.targets.filter(x=>x!==t); r.length?enterPath(r):toTree(); }
function toTree(){ const back = S.mode!=='tree' ? S.ret : null; S.view='tree'; S.mode='tree'; S.focus=null; S.hist=[]; S.targets=[]; S.panel='list'; S.dep=null; if(back) S.sel=back.sel; S.ret=null; render(); if(back) stage.scrollTo({left:back.sl, top:back.st}); }
function toBoard(){ S.view='board'; S.mode='tree'; S.focus=null; S.hist=[]; S.targets=[]; S.dep=null; if(S.sel&&cards[S.sel].p!=='star') S.sel=null; render(); stage.scrollTo({left:0,top:0}); }
let picking=false; function pickMode(){ picking=true; $('pickBtn').textContent='點一張卡…'; }

// dependencies: commit on pick, refuse with one line
function depOpen(id){ S.dep = S.dep&&S.dep.card===id ? null : {card:id, q:''}; renderSide(); const q=$('depq'); if(q) q.focus(); }
function depSearch(v){ S.dep.q=v; S.dep.err=''; $('deplist').innerHTML=depListHTML(S.dep.card); }
function depPick(o){ S.dep.pick=o; S.dep.err=''; renderSide(); if(!o){ const q=$('depq'); if(q) q.focus(); } }
// Why "t waits for f" cannot be added, as one line, or '' when it can. me = the card the panel is on, named 「這張」.
const short = (id, n=16) => { const s=cards[id].t; return s.length>n ? s.slice(0,n).trimEnd()+'…' : s; };
function linkRefusal(f, t, me){ const nm=id=> id===me ? '這張' : `「${short(id)}」`;
  if(!cards[f]||!cards[t]) return '找不到這張卡';
  if(f===t) return '一張卡不能等自己，未新增';
  if(deps.some(d=>d[0]===f&&d[1]===t)) return `${nm(t)}本來就在等${nm(f)}，未新增`;
  if(waitsFor(f).has(t)) return `${nm(f)}已經在等${nm(t)}，不能反過來`;
  return ''; }
function depCommit(dir){ const me=S.dep.card, o=S.dep.pick; const [f,t] = dir==='blocked' ? [o,me] : [me,o];
  const no=linkRefusal(f,t,me); if(no){ S.dep.err=no; renderSide(); return; }
  deps.push([f,t]); S.dep=null; render(); }
function removeDep(f,t){ deps=deps.filter(d=>!(d[0]===f&&d[1]===t)); render(); }

// Drag to link, in 全圖 and 前置路徑: drag the dot on a card's right edge onto another card; the dropped-on card then waits for this one.
const linkH=document.createElement('button'); linkH.type='button'; linkH.className='tt-link-handle'; linkH.hidden=true; linkH.setAttribute('data-dc-id','link-handle'); linkH.setAttribute('aria-label','拉線設相依'); linkH.title='拖到另一張卡：那張卡要等這張'; layer.appendChild(linkH);
const NS='http://www.w3.org/2000/svg'; const ghostSvg=document.createElementNS(NS,'svg'); ghostSvg.setAttribute('class','tt-lines tt-ghost'); ghostSvg.setAttribute('data-dc-id','link-ghost');
ghostSvg.innerHTML='<defs><marker id="tt-garr" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z"/></marker></defs><path class="tt-ghost-line" marker-end="url(#tt-garr)"/>'; world.appendChild(ghostSvg);
const ghostLabel=document.createElement('div'); ghostLabel.className='tt-ghost-label map-shared-surface'; ghostLabel.hidden=true; ghostLabel.setAttribute('data-dc-id','link-ghost-label'); layer.appendChild(ghostLabel);
const linkNote=document.createElement('div'); linkNote.className='tt-link-note map-shared-surface'; linkNote.hidden=true; linkNote.setAttribute('role','status'); linkNote.setAttribute('data-dc-id','link-note'); layer.appendChild(linkNote);
let drag=null, flash=null, noteTimer=null, lastLink=null;
const canLink = () => S.view==='tree' && S.mode!=='focus';
function placeHandle(){ const id = drag ? drag.from : hover; const p = id && id!=='star' && canLink() && !els[id].hidden ? P2[id] : null;
  linkH.hidden=!p; if(!p) return; linkH.dataset.id=id; linkH.dataset.on=String(!!drag); linkH.style.left=(p.x+p.w)+'px'; linkH.style.top=(p.y+p.h/2)+'px'; }
function dragTo(wx, wy, over){ const a=P2[drag.from]; drag.over = over && over!=='star' && over!==drag.from ? over : null;
  const no = drag.over ? linkRefusal(drag.from, drag.over) : '';
  order.forEach(id=>{ els[id].dataset.drop = id===drag.from ? 'from' : id===drag.over ? (no?'no':'ok') : ''; });
  ghostSvg.querySelector('.tt-ghost-line').setAttribute('d', `M${a.x+a.w},${a.y+a.h/2} L${wx},${wy}`); ghostSvg.dataset.tone = no ? 'no' : drag.over ? 'ok' : '';
  ghostLabel.hidden=false; ghostLabel.dataset.tone = no ? 'no' : ''; ghostLabel.textContent = no || (drag.over ? `「${short(drag.over)}」要等「${short(drag.from)}」` : '拖到的卡要等這張');
  ghostLabel.style.left=(wx+14)+'px'; ghostLabel.style.top=(wy+14)+'px'; }
function dragEnd(drop){ const {from, over}=drag; drag=null; order.forEach(id=>els[id].dataset.drop=''); ghostSvg.querySelector('.tt-ghost-line').removeAttribute('d'); ghostLabel.hidden=true;
  if(!drop){ placeHandle(); return; }
  const no=linkRefusal(from, drop); if(!no){ deps.push([from, drop]); flash=[from, drop]; lastLink=[from, drop]; } else lastLink=null;
  render(); showNote(no ? no : `已新增：「${short(drop)}」要等「${short(from)}」`, no?'no':'ok', drop, !no, no?4000:7000); }
// The one-line notice, anchored to the dropped-on card; it takes the first spot beside that card that leaves every card's title uncovered.
function showNote(text, tone, anchor, withUndo, ms){
  linkNote.innerHTML=''; const t=document.createElement('span'); t.textContent=text; linkNote.appendChild(t);
  if(withUndo){ const u=document.createElement('button'); u.type='button'; u.className='tt-link-undo'; u.textContent='復原'; u.setAttribute('data-dc-id','link-undo'); u.onclick=e=>{ e.stopPropagation(); undoLink(); }; linkNote.appendChild(u); }
  linkNote.hidden=false; linkNote.dataset.tone=tone; highlight();
  const p=P2[anchor], w=linkNote.offsetWidth, h=linkNote.offsetHeight, z=S._z, rb=room.getBoundingClientRect();
  const titles=()=>order.filter(id=>!els[id].hidden).flatMap(id=>[...els[id].querySelectorAll('.ia-canvas-title,.tt-cc-title')]).map(e=>e.getBoundingClientRect());
  const cands=[[p.x, p.y+p.h+4],[p.x, p.y-h-4],[p.x+p.w+8, p.y+(p.h-h)/2],[p.x-w-8, p.y+(p.h-h)/2],[p.x+4, p.y+p.h-h-4]];
  const clearR=rb.right-coverR()-12, TT=titles(), boxes=order.filter(id=>!els[id].hidden).map(id=>[id, els[id].getBoundingClientRect()]);
  const hit=(r,q)=>Math.max(0, Math.min(r.right,q.right)-Math.max(r.left,q.left))*Math.max(0, Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top));
  let best=null;
  for(const [x0,y0] of cands){ linkNote.style.left=x0+'px'; linkNote.style.top=y0+'px';
    const over=linkNote.getBoundingClientRect().right-clearR; if(over>0) linkNote.style.left=(x0-over/z)+'px';
    const r=linkNote.getBoundingClientRect(); if(r.left<rb.left+coverL()+8 || TT.some(q=>hit(r,q)>0)) continue;
    const cost=boxes.reduce((n,[id,q])=>n+hit(r,q)*(id===anchor?0.5:1),0);
    if(!best||cost<best.cost) best={cost, x:parseFloat(linkNote.style.left), y:y0}; }
  if(best){ linkNote.style.left=best.x+'px'; linkNote.style.top=best.y+'px'; } else { linkNote.style.left=cands[4][0]+'px'; linkNote.style.top=cands[4][1]+'px'; }
  clearTimeout(noteTimer); if(!instant) noteTimer=setTimeout(hideNote, ms); }
function hideNote(){ linkNote.hidden=true; flash=null; lastLink=null; highlight(); }
function undoLink(){ if(!lastLink||linkNote.hidden) return; const [f,t]=lastLink; deps=deps.filter(d=>!(d[0]===f&&d[1]===t)); lastLink=null; flash=null; render();
  showNote(`已復原：「${short(t)}」不再等「${short(f)}」`, 'ok', t, false, 3000); }
const worldPt = e => { const r=world.getBoundingClientRect(); return [(e.clientX-r.left)/S._z, (e.clientY-r.top)/S._z]; };
const cardAt = e => document.elementsFromPoint(e.clientX, e.clientY).map(n=>n.closest&&n.closest('.tt-node')).find(Boolean)?.dataset.id || null;
linkH.addEventListener('mouseleave',e=>{ if(drag || (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.tt-node')===els[linkH.dataset.id])) return; hover=null; highlight(); });
linkH.addEventListener('click',e=>e.stopPropagation());
linkH.addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); closeMenu(); linkNote.hidden=true; flash=null; drag={from:linkH.dataset.id, over:null}; linkH.setPointerCapture(e.pointerId); placeHandle(); dragTo(...worldPt(e), null); });
linkH.addEventListener('pointermove',e=>{ if(drag) dragTo(...worldPt(e), cardAt(e)); });
linkH.addEventListener('pointerup',e=>{ if(!drag) return; const on=cardAt(e); dragEnd(on && on!=='star' ? on : null); });
linkH.addEventListener('pointercancel',()=>{ if(drag) dragEnd(null); });

// agent switch + notice (the product's notice surface)
function agent(fn,cmd){ prevView=snap(); fn(); $('lastcmd').textContent='（剛執行：'+cmd+'）';
  const label = S.view==='board'?'白板' : S.mode==='focus'?`聚焦：${cards[S.focus].t}`: S.mode==='path'?`前置路徑：${S.targets.map(t=>cards[t].t).join('、')}`:'全圖';
  $('toastText').textContent=`代理切換到「${label}」`; $('toastUndo').hidden=false; $('toast').hidden=false; }
function undoAgent(){ if(prevView){ S=prevView; prevView=null; render(); } hideToast(); }
function hideToast(){ $('toast').hidden=true; }
let legacyTimer=null;
function legacy(n){ closeMenu(); closeZoomMenu(); $('toastText').textContent=`「${n}」是原有功能，這份稿不展示`; $('toastUndo').hidden=true; $('toast').hidden=false; clearTimeout(legacyTimer); legacyTimer=setTimeout(()=>{ if($('toastUndo').hidden) hideToast(); }, 2600); }

// card menu: in 全圖 the view entries sit above the product's own; no 新增 there (cards are added on a 白板 or in 清單)
function openMenu(id,x,y){ const m=$('menu'), k=cards[id].k, ct=CHILD_TYPE[k], tree=S.view==='tree';
  const item=(label,fn,icon)=>`<button type="button" role="menuitem" class="map-menu-item" onclick="${fn}"><span class="map-menu-item-label">${icon||''}${label}</span></button>`;
  const second = S.mode==='path' ? item(S.targets.includes(id)?'移除目標':'加為目標',`closeMenu();toggleTarget('${id}')`,IC.path) : item('前置路徑',`closeMenu();enterPath(['${id}'])`,IC.path);
  m.innerHTML=(tree ? item('聚焦',`closeMenu();enterFocus('${id}')`,IC.focus)+second+'<div role="separator" class="map-menu-divider"></div>' : '')
    +item('開啟白板',`legacy('開啟白板')`,IC.board)+item('編輯文字',`legacy('編輯文字')`,IC.text)+item('編輯目標日',`legacy('編輯目標日')`,IC.schedule)+item('編輯胃口',`legacy('編輯胃口')`,IC.workload)+(!tree&&ct?item('新增 '+TYPE[ct][1],`legacy('新增 ${TYPE[ct][1]}')`,typeIcon(ct)):'');
  $('menuAway').hidden=false; const r=room.getBoundingClientRect(); const h=m.offsetHeight;
  const w=m.offsetWidth||228, maxL=r.width-coverR()-w-8; let left=x-r.left; if(left>maxL) left=Math.max(8, Math.min(maxL, left-w)); // would reach the panel: open to the left of the pointer
  m.style.left=left+'px'; m.style.top=Math.max(8, Math.min(y-r.top, r.height-h-8))+'px'; }
function openMenuAt(id,btn){ const r=btn.getBoundingClientRect(); openMenu(id, r.left, r.bottom+4); }
function closeMenu(){ $('menuAway').hidden=true; }

// ⌘K: the product's dialog and commands, plus the two view verbs and the mode steps
function openPalette(){ $('palette').hidden=false; const i=$('pin'); i.value=''; renderPalette(); i.focus(); }
function closePalette(){ $('palette').hidden=true; }
function renderPalette(){ const q=$('pin').value.trim(); const pl=$('plist'); pl.innerHTML='';
  const old=n=>()=>legacy(n);
  const cmds=[['切換全圖'+(S.view==='tree'?'（目前）':''),()=>toTree(),true,IC.tree,1],['切換白板'+(S.view==='board'?'（目前）':''),()=>toBoard(),true,IC.canvas,1],['返回全圖',()=>toTree(),S.view==='tree'&&S.mode!=='tree',IC.tree,1],['聚焦選取的卡（F）',()=>focusSelected(),!!focusableSel(),IC.focus,1],['上一步',()=>stepBack(),S.mode==='focus'&&S.hist.length,IC.focus,1],
    ['切換階層清單',()=>toggleList(),true,IC.list],['切換批次設定',old('切換批次設定'),true,''],['新增卡片',old('新增卡片'),S.view==='board',IC.add],['回到星白板',()=>toBoard(),true,IC.home],['切換格線',old('切換格線'),true,''],['切換語言（English）',old('切換語言'),true,'']].filter(c=>c[2]&&c[0].includes(q));
  if(cmds.length){ const g=document.createElement('div'); g.className='map-cmdk-group'; g.innerHTML='<div class="map-menu-heading">指令</div>';
    cmds.forEach(([t,f,,ic,isNew],n)=>{ const b=document.createElement('button'); b.type='button'; b.className='map-menu-item map-cmdk-item'+(n===0?' is-active':''); if(isNew) b.setAttribute('data-dc-id','cmd-new'); b.innerHTML=`<span class="map-menu-item-label">${ic||'<span class="map-icon"></span>'}<span class="map-cmdk-item-title">${t}</span></span>`; b.onclick=()=>{closePalette(); f();}; g.appendChild(b); }); pl.appendChild(g); }
  const all=order.filter(i=>i!=='star'&&cards[i].t.toLowerCase().includes(q.toLowerCase())); const hits=all.slice(0,q?8:4);
  if(hits.length){ const g=document.createElement('div'); g.className='map-cmdk-group'; g.innerHTML='<div class="map-menu-heading">卡片</div>';
    hits.forEach(i=>{ const r=document.createElement('div'); r.className='tt-cmdk-row';
      r.innerHTML=`<button type="button" role="option" class="map-menu-item map-cmdk-item"><span class="map-menu-item-label">${typeIcon(cards[i].k)}<span class="map-cmdk-item-title">${esc(cards[i].t)}</span></span></button><button type="button" class="map-control map-control-sm">聚焦</button><button type="button" class="map-control map-control-sm">前置路徑</button>`;
      const [a,b,c]=r.querySelectorAll('button'); a.onclick=()=>{closePalette(); jumpTo(i);}; b.onclick=()=>{closePalette(); enterFocus(i);}; c.onclick=()=>{closePalette(); enterPath([i]);}; g.appendChild(r); });
    if(all.length>hits.length){ const m=document.createElement('div'); m.className='tt-none'; m.textContent=`還有 ${all.length-hits.length} 張，輸入以縮小`; g.appendChild(m); }
    pl.appendChild(g); }
  if(!cmds.length&&!hits.length) pl.innerHTML='<div class="tt-none">沒有符合的卡片或指令</div>'; }

// Esc closes the topmost layer, then steps back out of the mode. It never removes a target.
document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){ e.preventDefault(); openPalette(); }
  if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&lastLink&&!linkNote.hidden&&!/INPUT|TEXTAREA/.test((e.target||{}).tagName||'')){ e.preventDefault(); undoLink(); }
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='f'&&$('palette').hidden&&!/INPUT|TEXTAREA|SELECT/.test((e.target||{}).tagName||'')&&!(e.target&&e.target.isContentEditable)&&focusableSel()){ e.preventDefault(); focusSelected(); }
  if(e.key==='Escape'){ if(!$('palette').hidden) return closePalette();
    if(!$('menuAway').hidden) return closeMenu();
    if(!$('zoomMenu').hidden) return closeZoomMenu();
    if(!$('legend').hidden) return toggleLegend();
    if(drag) return dragEnd(null);
    if(S.dep){ S.dep=null; return renderSide(); }
    if(S.view!=='tree') return;
    if(S.mode==='path'&&S.panel==='detail') return backToList();
    if(S.mode==='focus') S.hist.length?stepBack():toTree(); else if(S.mode==='path') toTree(); }
});
document.addEventListener('click',()=>{ closeZoomMenu(); if(!$('legend').hidden) toggleLegend(); });

// zoom: the header's zoom menu, as in the product. Nothing here runs by itself except the first arrival.
// 縮放至全部: back to 100% (the floor), columns as wide as the clear width allows (156 to 248px). A map that still does not fit pans.
function fitChoose(){ S.zoom=ZMIN; S.fitW=clearW(); const lay=layout().pos; const w=Math.max(...Object.values(lay).map(p=>p.x+p.w))+PAD;
  S.ox=Math.max(coverL()+8, Math.round(coverL()+(clearW()-w)/2)); }
function fit(){ if(S.view!=='tree') return; fitChoose(); render(); stage.scrollTo({left:0, top:0}); }
function setZoom(z){ if(S.view!=='tree') return; S.zoom=Math.max(ZMIN, Math.min(ZMAX, Math.round(z*10)/10)); render(); }
function zoomBy(d){ setZoom(S.zoom+d); }
function zoomToSelection(){ if(S.sel) reveal(S.sel); }
function toggleZoomMenu(e){ e.stopPropagation(); const m=$('zoomMenu'); m.hidden=!m.hidden; $('zoomBtn').setAttribute('aria-expanded', String(!m.hidden)); }
function closeZoomMenu(){ $('zoomMenu').hidden=true; $('zoomBtn').setAttribute('aria-expanded','false'); }
// Pan only, by the smallest distance that brings a card out from under a panel or the edge. Never zooms.
function boxOnScreen(id){ const p=P2[id]; if(!p) return null; const z=S._z, r=world.getBoundingClientRect(), rr=room.getBoundingClientRect(); return {l:r.left-rr.left+p.x*z, r:r.left-rr.left+(p.x+p.w)*z, t:r.top-rr.top+p.y*z, b:r.top-rr.top+(p.y+p.h)*z}; }
function inClear(id){ const b=boxOnScreen(id); if(!b) return true; return b.l>=coverL()+8 && b.r<=room.clientWidth-coverR()-8 && b.t>=96 && b.b<=room.clientHeight-70; }
function reveal(id){ const b=boxOnScreen(id); if(!b||(els[id]&&els[id].hidden)) return; const L=coverL()+16, R=room.clientWidth-coverR()-44; let dx=0, dy=0;
  if(b.r>R) dx=b.r-R; if(b.l-dx<L) dx=b.l-L; if(b.b>room.clientHeight-80) dy=b.b-(room.clientHeight-80); if(b.t-dy<100) dy=b.t-100;
  if(dx<0 && stage.scrollLeft+dx<0){ S.ox+=Math.round(-dx-stage.scrollLeft); world.style.marginLeft=S.ox+'px'; dx=-stage.scrollLeft; }
  if(dx||dy) stage.scrollTo({left:stage.scrollLeft+dx, top:stage.scrollTop+dy}); }
// a card's own arrows bright, the rest dim, on hover or selection
function highlight(){ placeHandle(); let id = hover || S.sel; const paths=[...document.querySelectorAll('#lines .tt-dep')]; if(id && els[id] && els[id].hidden) id=null;
  const own = id && paths.some(p=>p.dataset.f===id||p.dataset.t===id);
  paths.forEach(p=>{ p.classList.remove('dim','hl'); if(flash && p.dataset.f===flash[0] && p.dataset.t===flash[1]){ p.classList.add('hl'); p.parentNode.appendChild(p); return; } if(!own) return; p.classList.add(p.dataset.f===id||p.dataset.t===id?'hl':'dim'); if(p.classList.contains('hl')) p.parentNode.appendChild(p); }); }
function setDark(on){ const tl=$('tl'); const dark = on===undefined ? !tl.classList.contains('tl-theme__dark') : on; tl.classList.toggle('tl-theme__dark',dark); tl.classList.toggle('tl-theme__light',!dark); }
addEventListener('resize',()=>render());

// note strip under the product frame (not product)
{ const bet=order.find(i=>cards[i].k==='bet'), last=order.filter(leaf).pop(); const short=i=>cards[i].t.slice(0,18);
  const what = DS==='scale' ? '產生的 40 張卡，不是真實資料' : '示例資料，虛構';
  $('anno').innerHTML=`說明，不在產品上：${what}。<b>模擬代理下指令</b><button data-a="focus">focus ${esc(short(bet))}</button><button data-a="path">path ${esc(short(last))}</button><button data-a="tree">view tree</button><button data-a="canvas">view canvas</button><b>顯示</b><button data-a="dark">深色／淺色</button><span id="lastcmd" data-dc-id="lastcmd"></span>`;
  $('anno').onclick=e=>{ const a=e.target.dataset.a; if(a==='focus') agent(()=>enterFocus(bet),'blueprint focus '+short(bet)); if(a==='path') agent(()=>enterPath([last]),'blueprint path '+short(last)); if(a==='tree') agent(()=>toTree(),'blueprint view tree'); if(a==='canvas') agent(()=>toBoard(),'blueprint view canvas'); if(a==='dark') setDark(); }; }

room.classList.add('tt-instant');
// scenario hook, e.g. ?s=data:rocket|zoom:1|focus:b2
// data:demo|rocket|scale · board · dark · list · legend · palette · shelfhover · zoommenu · zoom:1.3 · fit · sel:ID · hover:ID · focus:ID · path:ID,ID · drag:FROM,TO · drop:FROM,TO · undrop:FROM,TO
// menu:ID · dep:ID · deppick:ID,OTHER · depcycle:ID,OTHER,blocked|blocks · depunknown:ID · agentfocus:ID · scroll:x,y · see:ID
if(TOKENS.some(t=>t[0]==='board')) S.view='board';
render();
TOKENS.forEach(([k,v])=>{ const ids=v.split(',').map(rid);
  if(k==='dark') setDark(true);
  if(k==='list') toggleList();
  if(k==='legend') toggleLegend();
  if(k==='zoom') setZoom(Number(v));
  if(k==='fit') fit();
  if(k==='sel') selectCard(ids[0]);
  if(k==='hover'){ hover=ids[0]; highlight(); }
  if(k==='focus') enterFocus(ids[0]);
  if(k==='path') enterPath(ids);
  if(k==='palette') openPalette();
  if(k==='shelfhover') $('shelfFocus').dispatchEvent(new MouseEvent('mouseover',{bubbles:true})), $('shelfFocusTip').setAttribute('data-open','true');
  if(k==='zoommenu') $('zoomBtn').click();
  if(k==='menu'){ selectCard(ids[0]); const r=els[ids[0]].getBoundingClientRect(); openMenu(ids[0], r.right-30, r.top+24); }
  if(k==='dep'){ selectCard(ids[0]); depOpen(ids[0]); }
  if(k==='deppick'){ selectCard(ids[0]); depOpen(ids[0]); depPick(ids[1]); }
  if(k==='depcycle'){ selectCard(ids[0]); depOpen(ids[0]); depPick(ids[1]); depCommit(v.split(',')[2]); }
  if(k==='depunknown'){ selectCard(ids[0]); depOpen(ids[0]); S.dep.pick='gone'; S.dep.pickName=v.split(',')[1]||'（這張卡剛被移除）'; depCommit('blocked'); }
  if(k==='agentfocus') agent(()=>enterFocus(ids[0]),'blueprint focus '+cards[ids[0]].t);
  if(k==='scroll'){ const [x,y]=v.split(',').map(Number); stage.scrollTo({left:x, top:y}); }
  if(k==='see') reveal(ids[0]);
  if(k==='drag'){ drag={from:ids[0], over:null}; placeHandle(); const b=P2[ids[1]]; dragTo(b.x+b.w*0.62, b.y+b.h*0.55, ids[1]); }
  if(k==='drop'){ drag={from:ids[0], over:null}; dragEnd(ids[1]); }
  if(k==='undrop'){ drag={from:ids[0], over:null}; dragEnd(ids[1]); undoLink(); }
});
instant=false; requestAnimationFrame(()=>requestAnimationFrame(()=>room.classList.remove('tt-instant')));
