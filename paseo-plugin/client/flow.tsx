import { useEffect, useRef, useState } from 'react';
import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { readEditor, applyEditor, readSkills } from '../shared/editor.ts';
import { bridgeCards } from '../shared/bridge.ts';
import { mountWorkflowEditor } from '../shared/editor.mjs';

export function FlowPanel({workspaceId}:PluginWorkspacePanelProps){
  const skills=useRpc(readSkills), read=useRpc(readEditor), apply=useRpc(applyEditor), marks=useRpc(bridgeCards);
  const rpc=useRef({read,apply,marks,skills});rpc.current={read,apply,marks,skills};
  const holder=useRef<HTMLDivElement>(null);
  const [error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true, editor:{destroy():void}|undefined;
    const reload=()=>rpc.current.read({workspaceId});
    const load=async()=>{
      const [snapshot,cards]=await Promise.all([reload(),rpc.current.marks({workspaceId}).catch(()=>undefined)]);
      if(!active||!holder.current)return;
      const runMarks:Record<string,Record<string,{total:number;blocked:number;cards:{slug:string;title?:string;blocked:boolean}[]}>>=Object.create(null);
      for(const card of cards?.cards??[]){
        if(!card.stage)continue;
        const flow=runMarks[card.workflow]??=Object.create(null);
        const mark=flow[card.stage]??={total:0,blocked:0,cards:[]};
        mark.cards.push({slug:card.slug,title:card.title,blocked:card.stalled===true});mark.total++;if(card.stalled)mark.blocked++;
      }
      editor=mountWorkflowEditor(holder.current,{snapshot,draftKey:snapshot.projectKey,kind:'paseo',language:navigator.language,canEdit:true,
        initialWorkflow:snapshot.pages['docs/dev/README.md']?'dev':undefined,runMarks,reload,loadSkills:()=>rpc.current.skills({workspaceId}),
        save:({base,actions}:{base:typeof snapshot;actions:Record<string,unknown>[]})=>rpc.current.apply({workspaceId,base:base.pages,actions})});
    };
    setError('');void load().catch(e=>{if(active)setError(String(e.message));});
    return ()=>{active=false;editor?.destroy();};
  },[workspaceId,attempt]);
  return <div style={{flex:1,minHeight:0,height:'100%',display:'flex'}} ref={holder}>{error && <button onClick={()=>setAttempt(n=>n+1)}>{error} · {navigator.language.startsWith('zh')?'重試':'Try again'}</button>}</div>;
}
