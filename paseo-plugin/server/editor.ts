import {createHash} from 'node:crypto';
import {readdir,readFile,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {projectExtensions,run} from './flow.ts';

const hash = (text:string) => createHash('sha256').update(text).digest('hex');
export async function editorSnapshot(project:string) {
  const root=await realpath(project), pages:Record<string,string|null>={};
  const docs=join(root,'docs');
  const folders=await readdir(docs,{withFileTypes:true}).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return [];throw error;
  });
  for(const dir of folders.sort((a,b)=>a.name.localeCompare(b.name))){
    if(!dir.isDirectory() || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(dir.name))continue;
    const path='docs/'+dir.name+'/README.md', file=join(root,path);
    try {
      if(await realpath(file)!==file)continue;
      const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await readFile(file));
      if(/^stages:/m.test(text.split(/\r?\n---[ \t]*\r?\n/)[0]))pages[path]=text;
    }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  return {projectKey:hash(root),version:hash(JSON.stringify(pages)),pages,extensions:await projectExtensions(root)};
}

export async function applyPages(de:string,root:string,originals:Record<string,string|null>,actions:Record<string,unknown>[]){
  const base=Object.fromEntries(Object.entries(originals).map(([path,text])=>[path,text===null?null:hash(text)]));
  const result=await run(de,['flow','apply'],root,{...process.env,DE_FLOW_REFUSAL:'json'},JSON.stringify({base,actions}));
  if(result.exit===2){
    const error=JSON.parse(result.stderr);
    return {status:'refused' as const,kind:String(error.kind),reason:String(error.message)};
  }
  if(result.exit!==0 && result.exit!==3)throw Error(result.stderr);
  return {status:result.exit===0?'saved' as const:'stale' as const,current:await editorSnapshot(root)};
}
