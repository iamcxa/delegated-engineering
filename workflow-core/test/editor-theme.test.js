import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../editor/editor.css',import.meta.url),'utf8');
function color(hex){
  if(hex.length===3)hex=hex.split('').map(c=>c+c).join('');
  return hex.match(/[a-f0-9]{2}/gi).map(pair=>parseInt(pair,16)/255);
}
function luminance(rgb){
  const [r,g,b]=rgb.map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return r*.2126+g*.7152+b*.0722;
}
for(const theme of ['light','dark','review','review.dark']){
  test(theme+' status text has at least 4.5:1 contrast',()=>{
    const tokens={};
    for(const [,selector,body] of css.matchAll(/^(:root|\.review\.dark|\.dark|\.review)\{([^}]+)\}/gm)){
      if(selector!==':root' && !selector.slice(1).split('.').every(c=>theme.split('.').includes(c)))continue;
      for(const [,key,hex] of body.matchAll(/--([\w-]+):#([a-f0-9]{3,6})\b/g))tokens[key]=color(hex);
    }
    for(const [fg,bg,tint=0] of [['ask','ask-bg'],['ask','bg'],['warn','card'],['warn','surface'],['warn','warn-bg'],
      ['ok','soft',.1],['call','soft',.09],['back','soft',.1],['call','card'],['new','card'],
      ['dim','surface'],['dim','card'],['dim','soft'],['dim','highlight'],['on-accent','accent']]){
      const front=luminance(tokens[fg]);
      const back=luminance(tokens[bg].map((v,i)=>v*(1-tint)+tokens[fg][i]*tint));
      const ratio=(Math.max(front,back)+.05)/(Math.min(front,back)+.05);
      assert.ok(ratio>=4.5,fg+' on '+bg+': '+ratio);
    }
  });
}
