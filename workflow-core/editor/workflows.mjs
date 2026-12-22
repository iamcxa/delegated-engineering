export function freeId(title,taken,fallback='step'){
  const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const base=/^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug) && !/^(true|false|yes|no|null|nan|inf|on|off)$/.test(slug)?slug:fallback;
  let id=base,n=2;while(taken.includes(id))id=base+'-'+n++;
  return id;
}

function summary(text) {
  return text.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+|^\s*>\s?/gm, '')
    .replace(/(`+)(.*?)\1/g, '$2')
    .replace(/(\*\*|__|\*)(.*?)\1/g, '$2');
}

export function allWorkflows(models,{T,esc,button,canMake,dirty}){
  const names=Object.keys(models), links=f=>models[f].allSteps.filter(s=>s.calls && models[s.calls]);
  if(!names.length)return `<div class="empty"><h2>${T('No workflows in this project')}</h2><p>${T('A workflow is the steps a card goes through.')}</p>${canMake?button('new',T('New workflow'),'',false,'pri'):''}</div>`;
  const order=[],visit=f=>{if(order.includes(f))return;order.push(f);links(f).forEach(s=>visit(s.calls));};
  names.filter(f=>!names.some(source=>links(source).some(s=>s.calls===f))).forEach(visit);names.forEach(visit);
  return '<div class="flows">'+order.map(f=>`<div class="fcol"><button class="fcard" data-act="flow" data-arg="${esc(f)}">${dirty.has(f)?'<span class="tags"><span class="tag new">'+T('Edited, not saved')+'</span></span>':''}<b>${esc(models[f].title)}</b><span class="dim">${esc(summary(models[f].purpose||models[f].description||''))}</span><span>${T(models[f].steps.length===1?'{0} step':'{0} steps',models[f].steps.length)}</span></button>${links(f).map(s=>`<button class="hand" data-act="goto" data-arg="${esc(f+'/'+s.id)}">${esc(s.title)} → ${esc(models[s.calls].title)} <span class="dim">${T(s.wait?'waits for the result':'does not wait')}</span></button>`).join('')}</div>`).join('')+'</div>';
}
