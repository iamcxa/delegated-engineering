// Geometry is relative to the embedded editor, including when a host has a feedback column.
export function layers(doc){
  const win=doc.defaultView;
  const $=q=>doc.querySelector(q);
  const mid=$('.mid'),side=$('.side'),map=$('.cv'),reader=$('.reader'),wire=$('.connector');
  const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');
  const rect=node=>node?.getBoundingClientRect();
  const active=()=>$('.piece[data-act=read][aria-expanded=true]');
  const gap=parseFloat(win.getComputedStyle(mid).getPropertyValue('--gap'));
  const mapMinimum=380;
  const maxPanelWidth=()=>mid.clientWidth-gap-mapMinimum;
  const textWidth=parseFloat(win.getComputedStyle(mid).getPropertyValue('--text-width'));
  const trigger=(key,badge=false)=>badge?$('.step-title .tag'):[...side.querySelectorAll('[data-act=part]')].find(el=>
    el.dataset.arg===(['title','describe'].includes(key)?'menu':key));
  function position(reveal=false){
    const card=$('.part-card'),row=active(),bounds=rect(side),head=rect($('.phead'));
    wire.hidden=true;
    if(!head || !bounds.width)return;
    if(row && !reader.hidden && !mid.classList.contains('stacked')){
      const box=rect(row),y=box.top+21;
      if(y>=head.bottom && y<bounds.bottom){
        wire.hidden=false;
        wire.style.left=rect(reader).right+'px';
        wire.style.width=box.left-rect(reader).right+'px';
        wire.style.top=y+'px';
      }
    }
    side.style.setProperty('--head-height',head.height+'px');
    if(!card)return;
    card.style.maxHeight=bounds.height-2*gap+'px';
    const anchor=trigger(card.dataset.open,card.dataset.badge==='true')??head;
    if(reveal && anchor!==head)anchor.scrollIntoView({block:'nearest'});
    const a=anchor===head?head:rect(anchor);
    const h=card.offsetHeight,w=card.offsetWidth;
    const below=a.bottom+8,above=a.top-h-8;
    const top=below+h<=bounds.bottom-gap?below:above;
    const left=Math.min(bounds.right-gap-w,a.left+(a.width-w)/2);
    card.style.left=Math.max(bounds.left+gap,left)+'px';
    card.style.top=Math.max(bounds.top+gap,top)+'px';
  }
  side.onscroll=()=>position();
  let drawMap,natural;
  function setMap(draw){drawMap=draw;natural=null;}
  function fit(){
    const stacked=mid.classList.contains('stacked');
    const room=mid.clientWidth-side.offsetWidth-gap;
    const replace=!reader.hidden && (stacked || room-textWidth-gap<mapMinimum);
    map.classList.toggle('covered',replace);
    map.inert=replace || stacked && !side.hidden;
    side.inert=stacked && !reader.hidden;
    let draw=$('.draw');
    if(draw && !replace && drawMap && map.clientWidth){
      natural??={html:draw.outerHTML,width:draw.offsetWidth};
      const compact=stacked || natural.width>map.clientWidth;
      if(compact && draw.dataset.compact!==String(map.clientWidth)){
        draw.outerHTML=drawMap(true,map.clientWidth);
        draw=$('.draw');
        draw.dataset.compact=map.clientWidth;
      }else if(!stacked && draw.dataset.compact && map.clientWidth>=natural.width){
        draw.outerHTML=natural.html;
        draw=$('.draw');
      }
      const center=mid.clientWidth/2;
      const x=Math.min(center,map.clientWidth-Number(draw.dataset.right));
      draw.style.marginLeft=Math.max(0,x-Number(draw.dataset.center))+'px';
    }
    // Measure the text, since even a single line has a 44px tap target on phones.
    const range=doc.createRange();
    for(const tag of mid.querySelectorAll('.lbl,.branch .tag,.step-title .tag,.reader-title .tag')){
      range.selectNodeContents(tag);
      tag.classList.toggle('wrapped',range.getBoundingClientRect().height>parseFloat(win.getComputedStyle(tag).lineHeight)*1.5);
    }
    position();
  }
  const duration=320,easing='cubic-bezier(.3,.7,.2,1)';
  function change(layer,origin,apply){
    if(reduced.matches){apply();return;}
    const from=rect(origin),oldMap=rect($('.node')),oldWidth=map.clientWidth;
    apply();
    const target=layer(),to=rect(target),node=rect($('.node'));
    if(oldMap && node && oldWidth && map.clientWidth && node.x!==oldMap.x){
      $('.draw').animate([{transform:`translateX(${oldMap.x-node.x}px)`},{transform:'none'}],{duration,easing});
    }
    if(!from?.width || !to?.width)return;
    const outline=doc.createElement('div');
    outline.className='outline';
    mid.append(outline);
    const frame=box=>({left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'});
    outline.animate([frame(from),frame(to)],{duration,easing}).onfinish=()=>outline.remove();
    if(target===side || target===reader)target.animate([{opacity:0},{opacity:0,offset:.6},{opacity:1}],420);
    else target.animate([{backgroundColor:'var(--highlight)'},{}],500);
  }
  function swap(node,direction=0){
    if(!reduced.matches)node?.animate([{opacity:.2,transform:`translateY(${direction*40}px)`},{opacity:1,transform:'none'}],
      {duration:direction?240:200,easing:'ease-out'});
  }
  return {maxPanelWidth,setMap,position,fit,change,swap,trigger,active};
}
