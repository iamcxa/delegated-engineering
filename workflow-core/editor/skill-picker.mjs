import {icon} from './icons.mjs';
import {skillRows} from './skills.mjs';
import {importLimit, importSkill} from './skill-metadata.mjs';

// Only the ordinary search box calls onQuery. Import input lives in memory on this mount.
export function mountSkillPicker(root, {T,state,query,catalog,loading,used,imports,onQuery,onPick,canImport}) {
  const doc=root.ownerDocument;
  const el=(tag, text) => {const node=doc.createElement(tag); if(text!==undefined)node.textContent=text;return node;};
  const button=text=>{const node=el('button',T(text));node.type='button';node.className='btn s';return node;};
  const input=el('input');
  input.type='text';input.role='combobox';input.id='skill';input.autocomplete='off';
  input.placeholder=T('Find or add a skill');input.setAttribute('aria-label',input.placeholder);
  input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls','skill-options');input.value=query;
  const list=el('div');list.id='skill-options';list.role='listbox';list.setAttribute('aria-label',T('Available skills'));
  const error=el('div',state.error??'');error.className='bad';error.setAttribute('role','status');
  const search=el('div');search.className='skill-search';
  search.innerHTML=icon('search');search.append(input);
  root.append(search,list,error);
  const sources={project:'Project',user:'User',plugin:'Plugin',workflow:'Used in a workflow',import:'Imported'};
  let rows=[], index=-1;
  const fail=msg=>{state.error=T(msg);error.textContent=state.error;};
  function choose(skill) {
    const refusal=onPick(skill);
    if(refusal){fail(refusal);return false;}
    return true;
  }
  function draw() {
    list.replaceChildren();input.setAttribute('aria-expanded',String(!!state.open));
    input.removeAttribute('aria-activedescendant');list.hidden=!state.open;
    if(!state.open)return;
    rows=skillRows(catalog(),used(),imports.values(),input.value);
    index=Math.min(index,rows.length-1);
    if(loading()){const status=el('div',T('Loading skills…'));status.role='status';list.append(status);}
    if(!rows.length){list.append(el('span',T('Type a skill name to search or add it.')));return;}
    let group='';
    for(const [i,skill] of rows.entries()){
      if(!input.value.trim() && skill.group!==group){
        group=skill.group;const heading=el('div',T(group));heading.className='lab skill-group';list.append(heading);
      }
      const option=el('button');option.type='button';option.role='option';option.id='skill-option-'+i;option.tabIndex=-1;
      option.setAttribute('aria-selected',String(i===index));
      option.append(el('strong',skill.source==='typed'?T('Add {0}',skill.name):skill.name));
      if(skill.source!=='typed'){
        option.append(el('small',T(sources[skill.source])));
        if(skill.description){const detail=el('span',skill.description);detail.className='skill-description';option.append(detail);}
      }
      option.onmousedown=e=>e.preventDefault();
      option.onclick=()=>choose(skill);
      list.append(option);
      if(i===index)input.setAttribute('aria-activedescendant',option.id);
    }
  }
  input.onfocus=input.onclick=()=>{state.open=true;draw();};
  input.oninput=()=>{state.open=true;index=-1;state.error='';error.textContent='';onQuery(input.value);draw();};
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape' && state.open){e.preventDefault();state.open=false;draw();return;}
    if(e.key==='Enter'){
      if(!state.open)return;
      e.preventDefault();
      const match=rows.find(s=>s.name===input.value.trim());
      const choice=rows[index]??match??rows[0];if(choice)choose(choice);
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();state.open=true;draw();
      index=rows.length?(index<0?(e.key==='ArrowDown'?0:rows.length-1):(index+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length):-1;
      draw();doc.getElementById('skill-option-'+index)?.scrollIntoView({block:'nearest'});
    }
  };
  root.onfocusout=e=>{if(!root.contains(e.relatedTarget)){state.open=false;draw();}};
  if(canImport){
    const toggle=button('Import SKILL.md');root.append(toggle);
    const form=el('div');form.className='skill-import';form.hidden=!state.importing;
    const note=el('p',T('The file stays in this browser and is never saved.'));note.className='dim';
    const label=el('label',T('Paste SKILL.md')),paste=el('textarea');label.append(paste);
    paste.rows=3;paste.value=state.paste??'';
    const fileLabel=el('label',T('Choose SKILL.md')),file=el('input');file.type='file';fileLabel.append(file);
    const use=button('Use skill');
    const importStatus=el('p',state.importError??'');importStatus.role='status';importStatus.className='bad';
    const problem=message=>{state.importError=T(message);importStatus.textContent=state.importError;};
    paste.oninput=()=>{state.paste=paste.value;state.file=null;file.value='';state.importError='';importStatus.textContent='';};
    file.onchange=()=>{state.file=file.files[0];state.importError='';importStatus.textContent='';};
    use.onclick=async()=>{
      const chosen=state.file;
      let text=paste.value;
      if(chosen){
        if(chosen.size>importLimit){problem('Choose text no larger than 256 KB.');return;}
        try{text=new TextDecoder('utf-8',{fatal:true}).decode(await chosen.arrayBuffer());}
        catch{problem('Choose a UTF-8 text file.');return;}
      }
      if(!root.isConnected || root.closest('fieldset')?.disabled)return;
      let skill;
      try{skill=importSkill(text);}catch(err){problem(err.message);return;}
      const refusal=onPick(skill);
      if(refusal){problem(refusal);return;}
      imports.set(skill.name,skill);
    };
    form.append(note,label,fileLabel,use,importStatus);root.append(form);
    toggle.setAttribute('aria-expanded',String(!form.hidden));
    // WebKit blurs the search box before the click, collapsing the list under the pointer.
    toggle.onmousedown=use.onmousedown=e=>e.preventDefault();
    toggle.onclick=()=>{state.open=false;draw();state.importing=!state.importing;form.hidden=!state.importing;toggle.setAttribute('aria-expanded',String(state.importing));if(state.importing)paste.focus();};
  }
  draw();return draw;
}
