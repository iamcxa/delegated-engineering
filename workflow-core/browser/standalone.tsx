// Offline host for de flow view. The embedded pages are the original README texts.
import {mountWorkflowEditor} from '../editor/screen.mjs';
const data = document.getElementById('flow-data')!;
const snapshot = {pages:JSON.parse(data.textContent!).pages,version:'file'};
mountWorkflowEditor(document.getElementById('root')!,{kind:'paseo',language:navigator.language,canEdit:false,
  initialWorkflow:data.dataset.workflow,snapshot,reload:async()=>snapshot,save:async()=>({status:'refused',reason:'Read-only'})});
