import {icon} from './icons.mjs';
import {cardSources,resultWord} from './words.mjs';

export function canvas({flow, phone, innerWidth, locked, stepName, T, esc, S, host, issues, flag, titleOf}) {
    const w = flow(), edit = !locked(), n = w.steps.length;
    const compact=phone(),W=compact?Math.max(96,Math.min(342,innerWidth-24)):288;
    const word = (s,name) => resultWord(name,T,s.displayResults??s.results);
    const active = S.panel?.t === 'step' && S.panel;
    const matches = (s,r) => active?.s===s.id && active.part==='route:'+r.name;
    const resultText = (s,r) => `${word(s,r.name)} → ${stepName(r.to)}`;
    const idx=id=>id===w.endId?n:w.steps.findIndex(s=>s.id===id);
    const inside=(s,i)=>compact?s.results.filter(r=>idx(r.to)!==i+1):[];
    const heights=w.steps.map((s,i)=>70+(compact && s.cards?22:0)+inside(s,i).reduce((h,r)=>
      h+4+18*Math.ceil(resultText(s,r).length*12/(W-26)),0));
    const gaps=w.steps.map((s,i)=>{
      const forward=s.results.filter(r=>idx(r.to)===i+1).map(r=>word(s,r.name)).join(', ');
      return Math.max(compact?86:68,32+16*Math.ceil(forward.length*7/(W/2-32)));
    });
    const positions=[26];
    heights.forEach((h,i)=>positions.push(positions[i]+h+gaps[i]));
    const y=i=>positions[i],end=y(n);
    const jumps = [];
    if (!phone()) w.steps.forEach((s, i) => s.results.forEach(r => { const j = idx(r.to); if (j >= 0 && j !== i + 1) jumps.push({ i, j, name: word(s,r.name), lit: matches(s,r), side: j > i ? 1 : -1 }); }));
    const L = [], lane = side => {
      const placed = []; jumps.filter(q => q.side === side).sort((a, b) => Math.abs(a.j - a.i) - Math.abs(b.j - b.i)).forEach(q => { let k = 0; while (placed.some(p => p.k === k && Math.min(p.i, p.j) <= Math.max(q.i, q.j) && Math.max(p.i, p.j) >= Math.min(q.i, q.j))) k++; q.k = k; placed.push(q); });
      return placed.length ? Math.max(...placed.map(p => p.k)) + 1 : 0;
    };
    const left=lane(-1),right=lane(1),LW=66;
    const x=left?46+(left-1)*LW+64:0,cx=x+W/2;
    const total=x+W+(right?156+(right-1)*LW:0);
    const line = (d, c = '', lit = false) => L.push(`<path d="${d}" class="${c}${lit?' lit':''}" marker-end="url(#ar${c})"/>`);
    line(`M${cx} 0V${y(0) - 4}`);
    w.steps.forEach((s,i)=>{
      const forward=s.results.filter(r=>idx(r.to)===i+1);
      const direct=!s.results.length || forward.length;
      const lit=forward.some(r=>matches(s,r)) || (!s.results.length && active?.s===s.id && active.part==='done');
      if(direct || edit)line(`M${cx} ${y(i)+heights[i]}V${y(i+1)-4}`,direct?'':'faint',lit);
    });
    let out = '';
    jumps.forEach((q, m) => {
      const a = y(q.i) + (q.side < 0 ? 35 : 24 + (q.k * 9) % 18), b = q.j === n ? end + 22 : y(q.j) + 42 - (q.k * 16) % 36;
      const px = q.side < 0 ? x - 46 - q.k * LW : x + W + 28 + q.k * LW, ex = q.side < 0 ? x : x + W;
      line(`M${ex} ${a}H${px}V${b}H${ex + (q.side < 0 ? -4 : 4)}`, q.side < 0 ? 'back' : '', q.lit);
      const mid = (a + b) / 2 - 8, to = q.j === n ? T('End') : w.steps[q.j].title;
      out += `<div class="lbl ${q.side < 0 ? 'l' : 'r'}${q.lit?' lit':''}" data-dc-id="line-${m}" title="${esc(q.name)} → ${esc(to)}" style="top:${mid}px;${q.side < 0 ? `left:${px}px` : `left:${px + 6}px`}">${esc(q.name)}</div>`;
    });
    const bad = issues;
    const tags = s => {
      const t = bad.some(b => b.s === s.id) ? [`<span class="tag prob" title="${T('Problem')}" aria-label="${T('Problem')}">!</span>`] : [], c = s.feedbackCount, d = s.difference, f = flag(s.id);
      if (host.runs && s.cards) t.push(`<span class="tag" data-act="cards" data-arg="${esc(s.id)}">${T(s.cards === 1 ? '{0} card' : '{0} cards', s.cards)}</span>`);
      if (s.blocked) t.push(`<span class="tag prob">${T('Blocked')} ${s.blocked}</span>`);
      if (host.feedback && c) t.push(`<span class="tag">${c} comment${c > 1 ? 's' : ''}</span>`);
      if (d && d.kind !== 'gone' && !f) t.push(`<span class="tag ver">${d.kind === 'new' ? 'New' : 'Changed'}</span>`);
      if (s.if) t.push('<span class="tag">'+T('Only under a condition')+'</span>');
      if (s.call) {
        const name = esc(titleOf(s.call.to));
        t.push(`<span class="tag handed" title="${name}">${icon('workflow')}<span>${name}</span></span>`);
      }
      if (s.ask) t.push(`<span class="tag ask">${icon('hand')}${T('Gate')}</span>`);
      if (f) t.unshift(`<span class="tag new">${T(f)}</span>`);
      return t.length ? `<span class="tags">${t.join('')}</span>` : '';
    };
    const on = (t, s) => S.panel && S.panel.t === t && S.panel.s === s ? ' on' : '';
    const sources=esc(cardSources(w,titleOf,T));
    const start = `<button class="pill${on('start')}" data-dc-id="start" data-act="start" title="${sources}" style="left:${x}px;width:${W}px"><b>${T('Start')}</b> <span class="dim">${sources}</span></button>`;
    w.steps.forEach((s, i) => {
      const H=heights[i];
      const caption=(s.excerpt || (s.filler?'':T('Nothing says how it is done.'))).replace(/[`*#]/g,'').replace(/\s+/g,' ');
      const labels=inside(s,i).map(r=>`<span class="inline-result ${idx(r.to)<=i?'l':'m'}${matches(s,r)?' lit':''}">${esc(resultText(s,r))}</span>`).join('');
      out += `<button title="${esc(s.title)}" class="node${on('step', s.id)}${s.call ? ' call' : ''}${s.ask ? ' asks' : ''}${bad.some(b => b.s === s.id) ? ' flawed' : ''}" data-dc-id="step-${esc(s.id)}" data-act="step" data-arg="${esc(s.id)}" style="left:${x}px;top:${y(i)}px;width:${W}px;height:${H}px"><span class="node-head"><b>${esc(s.title.trim() || T('Unnamed step'))}</b>${tags(s)}</span><span class="dim">${esc(caption)}</span>${labels}</button>`;
      const here = s.results.filter(r => idx(r.to) === i + 1), un = i + 1 < n && !w.steps.some(source => source.results.some(r => r.to === w.steps[i+1].id)) && !!s.results.length;
      const G = gaps[i];
      if (edit) out += `<button class="plus${S.panel && S.panel.t === 'add' && S.panel.after === s.id ? ' on' : ''}" data-dc-id="plus-${esc(s.id)}" data-act="plus" data-arg="${esc(s.id)}" aria-label="${esc(T('Add a step after {0}', s.title))}" style="left:${compact ? cx-56 : cx-12}px;top:${y(i) + H + G / 2 - (compact ? 22 : 12)}px">+</button>`;
      if(here.length || un){
        const label=un?T('no result leads here yet'):esc(here.map(r=>word(s,r.name)).join(', '));
        out+=`<div class="lbl m${here.some(r=>matches(s,r))?' lit':''}${un?' warn':''}" style="left:${cx+16}px;top:${y(i)+H+G/2}px;max-width:${W/2-16}px">${label}</div>`;
      }
    });
    const endResults=esc(w.results.map(name=>resultWord(name,T,w.results)).join(', '));
    out += `<button title="${endResults}" class="pill end${on('end')}" data-dc-id="end" data-act="end" style="left:${x}px;top:${end}px;width:${W}px"><b>${T('End')}</b> <span class="dim">${endResults}</span></button>`;
    const mk = c => `<marker id="ar${c}" class="${c}" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" viewBox="0 0 8 8" refX="6" refY="4" orient="auto"><path d="M0 0L8 4L0 8z"/></marker>`;
    return `<div class="draw" data-center="${cx}" data-right="${total-cx+(compact||right?0:16)}" style="width:${total}px">${start}<div class="tracks" style="height:${end + 76}px"><svg width="${total}" height="${end + 70}" aria-hidden="true"><defs>${mk('')}${mk('back')}${mk('faint')}</defs>${L.join('')}</svg>${out}</div></div>`;
  }
