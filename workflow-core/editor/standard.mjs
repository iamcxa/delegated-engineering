export const standard=['Inputs','Outputs','Good','Bad'];

export function splitStandard(text){
  const blocks=[];
  let fence, current;
  for(const line of text.match(/[^\n]*\n|[^\n]+$/g)??[]){
    const marker=line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    const item=!fence && line.match(/^- \*\*([^*:]+):?\*\*:?[\t ]*/);
    if(item || !current || current.label && !fence && !marker && /^\S/.test(line)){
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
  const parts=blocks.map(b=>{
    const value=changes[b.key];
    if(value==null || value===b.value)return b.raw;
    const body=b.label?value.replace(/\r?\n(?=\S)/g,'\n  '):value;
    return (b.value?b.before:b.prefix)+(b.label && !/\s$/.test(b.prefix)?' ':'')+body.replace(/\r?\n/g,newline)+b.after;
  });
  const inserted=new Map();
  for(const [i,row] of rows.slice(0,4).entries()){
    const value=changes[row.key];
    if(row.raw || !value?.trim())continue;
    const next=blocks.findIndex(b=>standard.indexOf(b.key)>i);
    const last=blocks.findLastIndex(b=>standard.includes(b.key));
    const firstLabel=blocks.findIndex(b=>b.label);
    const at=next>=0?next:last>=0?last+1:firstLabel>=0?firstLabel:blocks.length;
    const item='- **'+row.key+':** '+value.replace(/\r?\n/g,'\n').replace(/\n(?=\S)/g,'\n  ').replaceAll('\n',newline);
    if(at===blocks.length)parts.push((parts.join('') && !parts.at(-1).endsWith('\n')?newline:'')+item);
    else inserted.set(at,(inserted.get(at)??'')+item+newline);
  }
  for(const [index,value] of inserted){
    parts[index]=value+parts[index];
  }
  if(changes.intro)parts.unshift(changes.intro+(parts.length?newline+newline:''));
  return parts.join('');
}
