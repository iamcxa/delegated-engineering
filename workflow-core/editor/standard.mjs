export const standard=['Inputs','Outputs','Good','Bad'];

export function splitStandard(text){
  const blocks=[];
  let fence, current;
  for(const line of text.match(/[^\n]*\n|[^\n]+$/g)??[]){
    const marker=line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    const item=!fence && line.match(/^- \*\*([^*:]+):?\*\*:?[\t ]*/);
    if(item || !current || current.label && !fence && /^\S/.test(line)){
      current={label:item?.[1]??'',prefix:item?.[0]??'',raw:''};
      blocks.push(current);
    }
    current.raw+=line;
    if(marker && !fence)fence=marker;
    else if(marker?.startsWith(fence) && marker===line.trim())fence=undefined;
  }
  const seen=new Set();
  for(const [index,block] of blocks.entries()){
    const {label,prefix,raw}=block;
    block.key=standard.includes(label) && !seen.has(label)?label:'body'+index;
    seen.add(label);
    const body=raw.slice(prefix.length);
    block.value=body.trim();
    block.before=prefix+body.slice(0,body.length-body.trimStart().length);
    block.after=body.slice(body.trimEnd().length);
  }
  const rows=standard.map(key=>blocks.find(b=>b.key===key)??{key,label:key,value:''});
  const rest=blocks.filter(b=>!standard.includes(b.key) && (b.value||b.label));
  if(!rest.some(b=>!b.label))rest.unshift({key:'intro',label:'',value:''});
  return {text,blocks,rows:[...rows,...rest]};
}

export function joinStandard({text,blocks,rows},changes={}){
  const newline=text.includes('\r\n')?'\r\n':'\n';
  function formatItem(prefix,value){
    const before=/^ {0,3}(`{3,}|~{3,})/.test(value)?prefix.trimEnd()+'\n':prefix+(/\s$/.test(prefix)?'':' ');
    return (before+value).replace(/\r?\n(?=\S)/g,'\n  ').replace(/\r?\n/g,newline);
  }
  const parts=blocks.map(b=>{
    const value=changes[b.key];
    if(value===null)return b.after.includes(newline+newline)?newline:'';
    if(value===undefined || value===b.value)return b.raw;
    const prefix=b.value?b.before:b.prefix;
    return (b.label?formatItem(prefix,value):prefix+value.replace(/\r?\n/g,newline))+b.after;
  });
  const inserted=new Map();
  for(const [i,row] of rows.slice(0,4).entries()){
    const value=changes[row.key];
    if(row.raw || value==null || value && !value.trim())continue;
    const next=blocks.findIndex(b=>standard.indexOf(b.key)>i);
    const last=blocks.findLastIndex(b=>standard.includes(b.key));
    const firstLabel=blocks.findIndex(b=>b.label);
    const at=next>=0?next:last>=0?last+1:firstLabel>=0?firstLabel:blocks.length;
    const item=formatItem('- **'+row.key+':**',value);
    if(at===blocks.length)parts.push((parts.join('') && !parts.at(-1).endsWith('\n')?newline:'')+item);
    else inserted.set(at,(inserted.get(at)??'')+item+newline);
  }
  for(const [index,value] of inserted){
    parts[index]=value+(blocks[index].label?'':newline)+parts[index];
  }
  if(changes.intro)parts.unshift(changes.intro+(parts.length?newline+newline:''));
  return parts.join('');
}

// Reading order is independent of the file's template order.
export const sections=['Inputs','Good','Bad','how','Outputs'];
export const sectionFor=key=>standard.includes(key)?key:'how';

export function wholeStep(mine,theirs){
  return {text:mine,parts:[{whole:true,mine,theirs}]};
}

// A missing item is different from a present item whose value was cleared.
const value=(doc,key)=>doc.blocks.find(row=>row.key===key)?.value??null;

function rest(doc,keys,shared){
  return JSON.stringify(doc.blocks.flatMap(row=>{
    if(!keys.includes(row.key))return [row.raw.replace(/(\r?\n)+$/,'')];
    return shared.includes(row.key)?[[row.key]]:[];
  }));
}

function checked(doc,changes,keys){
  const text=joinStandard(doc,changes).trim(),read=splitStandard(text);
  const shared=keys.filter(key=>value(doc,key)!==null && changes[key]!==null);
  if(rest(doc,keys,shared)!==rest(read,keys,shared))return null;
  for(const key of keys){
    const expected=Object.hasOwn(changes,key)?changes[key]:value(doc,key);
    if(value(read,key)!==expected)return null;
  }
  return text;
}

export function mergeStandard(original,mine,theirs){
  const docs=[original,mine,theirs].map(splitStandard),[base,local,current]=docs;
  // Repeated labels have no unique value to transplant. Keep them in the rest.
  const keys=standard.filter(key=>!docs.some(doc=>doc.blocks.some(row=>row.label===key && row.key!==key)));
  const shared=keys.filter(key=>docs.every(doc=>value(doc,key)!==null));
  const [before,a,b]=docs.map(doc=>rest(doc,keys,shared));
  if(a!==before && b!==before && a!==b)return wholeStep(mine,theirs);
  const start=a!==before?local:current,changes={},parts=[];
  for(const key of keys){
    const old=value(base,key),m=value(local,key),t=value(current,key);
    if(old!==null && m!==t && !m && !t){
      changes[key]=null;
      continue;
    }
    if(m!==old && t!==old && m!==t)parts.push({key,label:key,mine:m??'',theirs:t??''});
    changes[key]=m===old?t:m;
  }
  const text=checked(start,changes,keys);
  if(text===null || parts.some(part=>useTheirs(text,part,theirs)===null))return wholeStep(mine,theirs);
  return {text,parts};
}

export function mineFor(text,part){
  return part.whole?text:value(splitStandard(text),part.key)??'';
}

export function useTheirs(text,part,theirs){
  if(part.whole)return theirs;
  return checked(splitStandard(text),{[part.key]:value(splitStandard(theirs),part.key)},standard);
}
