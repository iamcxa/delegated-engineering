export function resultWord(name,T,names) {
  const label=name==='PASSED'?T('Passed'):name==='REJECTED'?T('Rejected'):name;
  return names.some(r=>(r.name??r)===label)?name:label;
}

export function cardOpeners(flow) {
  const on=flow.on;
  if(flow['input-from'] || !on)return flow.from;
  const callers=on.workflow_call?.from;
  const keys=Array.isArray(callers)?callers.flatMap(item=>typeof item==='string'?[item]:item?.flow?[item.flow+'/'+item.step]:[]):[];
  if(Array.isArray(on.schedule))for(const item of on.schedule)keys.push('outside: '+(item.name??item.cron??''));
  if(Object.hasOwn(on,'workflow_dispatch'))keys.push('person');
  return keys;
}

export function outsideName(flow,key,T) {
  const name=key.slice(8).trim();
  const schedule=flow.on?.schedule;
  if(flow['input-from'] || !Array.isArray(schedule))return name;
  const item=schedule.find(entry=>(entry.name??entry.cron)===name);
  if(!item)return name;
  return T('Schedule: {0}',item.name && item.cron?T('{0} ({1})',name,item.cron):name);
}

export function cardSources(flow,titleOf,T) {
  const from=cardOpeners(flow);
  if(from.includes('any'))return T('Cards can come from any workflow');
  if(!from.length)return T('Nothing opens a card here yet');
  const person=from.includes('person');
  const ids=new Set(from.filter(k=>k!=='person').map(k=>k.startsWith('outside:')?k:k.split('/')[0]));
  const names=[...ids].map(id=>id.startsWith('outside:')?outsideName(flow,id,T):titleOf(id));
  if(!names.length)return T('Cards come from {0}',T('a person'));
  const last=names.pop();
  const common=last.endsWith(' workflow') && names.every(name=>name.endsWith(' workflow'));
  const list=names.length?T('{0} or {1}',names.map(name=>common?name.slice(0,-9):name).join(T(', ')),last):last;
  const source=common?T('the {0} workflow',list.slice(0,-9)):list;
  return T('Cards come from {0}',person?T('{0}, or a person opens one',source):source);
}

const reviewWords = {
  'Continue on the new file':'Continue on the new version',
  'This file cannot be written. Check its permissions.':'This version cannot be saved. Check your edit access.',
  'This file is not valid UTF-8.':'This workflow page is not valid UTF-8.',
  'This file could not be opened.':'This workflow page could not be opened.',
};

export function reviewWord(key,version){
  if(key==='Revert to file')return Number.isFinite(version)?'Revert to version '+version:'Revert to this version';
  return reviewWords[key]??key;
}

export function english(key,flow){
  const card=flow?.entity??'card',cards=flow?.plural??'cards';
  return key.replace(/\b([Ss])tep(s?)\b/g,(_,c,s)=>c+'tage'+s)
    .replace(/\b[Cc]ards?\b/g,word=>{
      const noun=word.endsWith('s')?cards:card;
      return word.startsWith('C')?noun[0].toUpperCase()+noun.slice(1):noun;
    }).replace(/\ba ([aeiou][a-z-]*)\b/gi,(pair,noun)=>noun===card?pair[0]+'n '+noun:pair);
}

export const ZH = {
    'Handed to {0}, waiting for the result':'交給 {0}，等它的結果','Handed to {0}, without waiting':'交給 {0}，不等結果',
    'Gate: wait for your decision':'等你同意後才繼續',
    ' workflow':' 流程','Gate':'要你同意','Workflow editor':'流程編輯器','Stage panel width':'步驟欄寬度',
    'Handed over, waits for its result':'交給別的流程，等它的結果','Handed over, does not wait':'交給別的流程，不等結果',
    'File: {0}':'檔案：{0}','Not saved yet':'還沒存','Not saved yet: {0}':'還沒存：{0} 項','All saved':'都存好了',
    'Standard':'標準','Inputs':'拿到什麼','Outputs':'要交出什麼','Good':'怎樣算好','Bad':'怎樣算不好',
    'How':'怎麼做','Who':'誰來做','Instructions':'說明','Also: {0}':'還有：{0}','View only here':'這裡只能看',
    'Not written separately':'沒有單獨寫','Open {0} in the wide view':'到寬的地方打開「{0}」',
    'See {0} in {1}':'這裡沒顯示：{0}。請到 {1} 查看和修改。',
    'Return instructions':'退回時的交代','Collapse':'收起','Edit':'改','Return to {0}':'回到 {0}',
    'Write this section':'寫這一段','Bring back my text':'找回剛才打的','Revert to file':'改回檔案裡的版本',
    'The worker doing this stage will read this section.':'做這一步的 agent 會讀到這一段。',
    'Not written separately. It may be in How.':'沒有單獨寫，可能寫在「怎麼做」裡。','Nothing written here yet.':'這裡還沒寫。',
    'Jump to':'跳到','the {0} workflow':'{0} 流程','; ':'；',
    'All of this stage’s page text is here. Open any part to read or edit':'流程頁這一步寫的都在這裡，點任何一段看全文、改',
    'All of this stage’s page text is here. Open any part to read':'流程頁這一步寫的都在這裡，點任何一段看全文',
    'All stage text is here. See the panel for the worker and routes.':'這一步在流程頁寫的文字都在這裡。誰來做、做完去哪，在右側欄位。',
    'Has not seen the earlier conversation':'沒看過前面的對話','The previous worker continues':'前一步的 agent 接著做',
    'Knows the earlier work. A new worker takes over if unavailable.':'看過前面的內容，叫不到時會換新的',
    'works in a separate copy, leaving the main one alone':'在另一份程式碼裡做，不動主要那份',
    '{0} receives {1}':'{0} 要收到 {1}','There are no separate fields to fill in.':'沒有可以分開填的欄位。',
    '{0} uses its own stages':'由 {0} 自己的步驟來做',
    'Gate: you approve':'你同意後','Add a gate':'先要你同意',

    'This condition is not guaranteed to be followed.':'沒有保證會照做。',
    'Blocked':'卡住','Schedule: {0}':'排程：{0}','{0} ({1})':'{0}（{1}）',
    'Gate: the card waits for your decision on every result.':'不管是哪個結果，卡片都會等你同意才繼續。',
    'Up to {0} times, then ask me':'最多 {0} 次，再不行就要你同意',
    'Up to {0} times, then the first officer decides':'最多 {0} 次，再不行就由帶隊的 agent 決定',
    'Up to {0} times, then stop this card':'最多 {0} 次，再不行就停下這張卡',
    'Condition':'條件','When it is not met, this step is skipped.':'條件不成立就跳過這一步。',
    'Cards can come from any workflow':'任何流程都可以開卡過來','Nothing opens a card here yet':'目前沒有人或流程會開卡到這裡',
    'What happens':'什麼情況','Cards come from {0}':'卡片來自 {0}','{0} or {1}':'{0} 或 {1}','{0}, or a person opens one':'{0}，或由人開卡',
    'Step options':'步驟選項','Rename':'重新命名','One-line description':'一句話說明',
    'When it starts':'什麼時候開始','After {0}':'接在 {0} 後面','Only under a condition':'有條件才做',
    'Only if {0}':'{0}才做','Otherwise it is skipped':'不然就跳過','Remove condition':'拿掉條件',
    'Do this step':'做這一步','Handed to {0}':'交給 {0}','Hand to another workflow':'交給別的流程',
    'Remove hand-off':'拿掉交接','Add a skill':'加 skill','Use a skill':'用 skill','Remove skill':'拿掉 skill',
    'Where it goes':'做完去哪','Where to':'去哪','Then':'再不行就','times':'次','Done':'做完',
    'Rejected: send back to an earlier step':'沒通過，退回前面的步驟','Another situation':'其他情況',
    'Whoever does this step reports the result when it happens and the card goes that way.':'遇到這個情況，執行的人就回報這個結果，卡片就照它走。',
    'Back to {0}':'退回 {0}','Up to {0} times':'最多 {0} 次','Ask me':'要你同意','The first officer decides':'由帶隊的 agent 決定',
    'Stop this card':'停下這張卡','Remove this result':'拿掉這種結果','Ask me first':'先問我',
    'Once you agree':'你同意後','Removed':'已拿掉',
    'Passed':'通過','Rejected':'沒通過',
    'When this step ends, whoever does it reports one of these results and the card follows it. You choose the names; write the situation in plain words.':'這一步做完時，執行的人回報其中一個結果，卡片就照它走。名稱自己取，寫成看得懂的情況。',
    'No results listed: when it is done the card goes to “{0}”':'沒有另外列結果：做完就去「{0}」',
    'When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.':'「{0}」做完時會回報其中一個結果，卡片就照它走。這些名稱來自它的結尾。',
    '“{0}” does not say how it can end.':'「{0}」沒有寫它會有哪些結果。',
    'Not passed, goes back':'沒通過，退回',
    'For example: not enough data':'例如：資料不夠',
    'from':'來自',', ':'、','→ {0} ({1})':'→ {0}（{1}）','{0} (not included here)':'{0}（未包含在這裡）',
    'None':'無','Choose a return destination first.':'請先選擇退回目的地。','That name is already in use or unavailable.':'這個名稱已被使用或不能使用。','The workflow or step is missing. Read the pages again.':'找不到流程或步驟，請重新讀取頁面。','Check the section headings, code fences and working clauses.':'請檢查段落標題、程式碼區塊及流程規則。','This file cannot be written. Check its permissions.':'無法寫入這個檔案，請檢查權限。','Writing requires Node.js 20.19.6 or later.':'寫入流程需要 Node.js 20.19.6 或更新版本。','The workflow writer is unavailable.':'目前無法使用流程寫入工具。','Enter a description on one line.':'請輸入單行說明。','Enter a name on one line.':'請輸入單行名稱。','Enter a condition on one line.':'請輸入單行條件。','Enter instructions with complete code fences and no stage heading or working clause.':'請輸入操作說明，程式碼區塊須完整，且不能包含步驟標題或流程規則。','Choose a valid result and destination.':'請選擇有效的結果及目的地。','Use valid, distinct names for these inputs or results.':'請為輸入或結果使用有效且不重複的名稱。','Choose a valid skill name and use it only once.':'請使用有效且不重複的 skill 名稱。','The writer could not apply this change. Check the value and try again.':'無法套用這項修改，請檢查內容後再試。',
    'Changed since you opened it: {0}. Your edits are kept.':'開啟後已變更：{0}。你的修改已保留。','workflow pages':'流程頁面','Save receipt missing. It is unknown whether these pages were saved: {0}.':'未收到儲存結果，無法確定這些頁面是否已儲存：{0}。','Read again':'重新讀取','The workflow writer is unavailable. This workflow is read-only.':'目前無法使用流程寫入工具，這個流程只能閱讀。','This file is not valid UTF-8.':'檔案不是有效的 UTF-8 文字。','This file could not be opened.':'無法開啟這個檔案。','The workflow page could not be parsed.':'無法解析這個流程頁面。','This change no longer fits the current page.':'這項修改無法套用到目前的頁面。','Discard all {0} unsaved changes?':'要放棄全部 {0} 項尚未儲存的修改嗎？','Discard all':'全部放棄','Discard all changes':'放棄全部修改','The pages could not be read. Your edits are kept.':'無法讀取頁面，你的修改已保留。','Save confirmed by reading the pages.':'已重新讀取頁面，確認儲存成功。',

    'Runs only if':'只在這個條件下執行','Goes back to':'退回到','Nowhere':'不退回','Not chosen yet':'尚未選擇','A new worker':'新的 agent','in its own working copy':'在自己的工作副本裡做','This return has no limit.':'這一步的退回次數沒有上限。',
    '{0} (missing)':'{0}（找不到）','Setting unknown':'無設定可查','On':'已開啟','Off':'未開啟','Before reporting':'回報之前','Before archiving':'歸檔之前','Before the step':'在這一步之前','After the step':'在這一步之後','During the step':'在這一步中',
    'This step needs one matching section in the page.':'頁面中需要一個對應這一步的段落。','Choose an earlier step for this return.':'請選擇前面的步驟作為退回目的地。','Enter a whole number greater than zero.':'請輸入大於零的整數。','Choose a workflow to wait for before routing its answers.':'請先選擇要等待的流程，再指定結果的去向。','The workflow “{0}” is missing.':'找不到流程「{0}」。','The workflow “{0}” cannot be read.':'無法讀取流程「{0}」。','The receiving workflow does not list this step as an opener.':'接手的流程未列出這個來源步驟。','The hand-off and the receiving workflow specify different inputs.':'交接所列的輸入與接手流程不同。','The receiving workflow does not declare “{0}”.':'接手的流程未宣告「{0}」這個結果。','Choose where “{0}” goes after the hand-off.':'請選擇交接後「{0}」要去哪一步。','Review this step before saving.':'請先檢查這一步再儲存。',

    'Find or add a skill':'搜尋或新增 skill','Available skills':'可用的 skill','Loading skills…':'正在載入 skill…','Checked this project, your own skills and installed plugins.':'已查找這個專案、你的個人 skill 及已安裝的外掛。','Add {0}':'新增 {0}',
    'Project':'專案','User':'你的','This project':'這個專案','Installed plugins':'已安裝的外掛','Yours':'你的','Plugin':'外掛','Used in a workflow':'流程已使用','Imported':'已匯入',
    'Not found on this computer':'這台電腦找不到','Only on your computer':'只在你的電腦上',
    'Type a skill name to search or add it.':'輸入 skill 名稱來搜尋或新增。',
    'This step already uses that skill.':'這一步已經用了這個 skill。',
    'Use letters, digits, underscores, periods, colons or hyphens. Start with a letter, digit or underscore.':'名稱只能使用英文字母、數字、底線、句點、冒號或連字號，開頭須為英文字母、數字或底線。',
    'This step cannot be edited now.':'目前無法編輯這一步。',
    'Import SKILL.md':'匯入 SKILL.md','Paste SKILL.md':'貼上 SKILL.md','Choose SKILL.md':'選擇 SKILL.md','Use skill':'使用這個 skill',
    'The file stays in this browser and is never saved.':'檔案只會在這個瀏覽器中讀取，不會儲存。',
    'Choose text no larger than 256 KB.':'請選擇不超過 256 KB 的文字。',
    'Use a SKILL.md with a valid name in its front matter.':'請使用在檔頭填有有效名稱的 SKILL.md。',
    'Choose a UTF-8 text file.':'請使用 UTF-8 文字檔。',

    'All workflows': '所有流程', 'New workflow': '新流程', 'Edit workflow': '編輯流程', 'Workflow details': '流程內容', 'Close': '關閉', 'Back': '返回', 'Cancel': '取消', 'Save': '存檔', 'Save to file': '存到檔案', 'Undo': '復原', 'Drop': '放棄', 'Editing': '編輯中', 'Not saved': '還沒存', 'saves to {0}': '存到 {0}', 'new, will be {0}': '新的，會存成 {0}',
    'the file changed on disk. Your changes are kept: {0}.': '檔案在別處被改過。你的修改都還在：{0} 項。', 'Continue on the new file': '接到新的檔案', 'Your changes that need a choice: {0}': '要你選的修改：{0} 項', 'Make the choice first': '先選好才能存', 'Continue first': '先按上面的接續',
    'Start': '開始', 'End': '結束', 'from {0}': '來自：{0}', 'a person': '人', 'nobody yet': '還沒有人', 'Asks you': '問你', 'New, not saved': '新的，還沒存', 'Edited, not saved': '改過，還沒存', 'Needs a choice': '要你選', '{0} card': '{0} 張卡', '{0} cards': '{0} 張卡', 'Hands to: {0}': '交給：{0}', 'no result leads here yet': '還沒有結果走到這裡', 'Add a step after {0}': '在「{0}」後面加一步',
    'Step {0}': '第 {0} 步', 'Name': '名稱', 'What it does': '做什麼', 'How it is done': '怎麼做', 'Skills': '要用的 skill', 'Add': '加入', 'Skill name': 'skill 名稱', 'When to use it': '什麼時候用', 'always': '每次都用', 'when {0}': '{0} 時用', 'Hands to another workflow': '交給別的流程', 'Not handed over': '不交給別的流程', 'Wait, and use its result': '等它的結果', 'Do not wait': '不等', 'What the new card gets': '新的卡會拿到', 'Who does it (set by Spacedock)': '誰做（由 Spacedock 決定）', 'The worker already on this card': '這張卡原本的工作者', '{0}, through its own steps': '「{0}」，照它自己的步驟', 'Where results go': '結果去哪', 'Add a result': '加一種結果', 'Result name': '結果名稱', 'Remove result {0}': '拿掉結果「{0}」', 'Choose a step': '選一個步驟', 'Ask me before the card goes on': '你同意後才繼續', 'When it goes wrong': '出問題時', 'Try again up to': '最多重做', 'times, then': '次，然後', 'ask me': '問我', 'stop the card': '停下這張卡', 'think again from the start': '回頭重想',
    'Delete step': '刪除步驟', 'The first step cannot be deleted.': '第一步不能刪除。', 'A card is at this step. Move it on first.': '有卡停在這一步，先讓它往下走。', 'Show the card': '看那張卡', 'The agent reads this line in the step:': 'agent 在這一步會讀到：',
    'Add a step': '加一步', 'Between {0} and {1}': '在「{0}」和「{1}」之間', 'Which results go on to {0}?': '哪些結果會接到「{0}」？', 'Which results lead to the new step?': '哪些結果會走到新步驟？', 'Goes to {0} today.': '現在去「{0}」。', 'Ends the card today. Tick it and the card goes on instead.': '現在會結束這張卡；勾了就會繼續往下走。', 'Pick at least one result. Otherwise no card reaches this step.': '至少勾一個，不然沒有卡會走到這一步。', 'Give the step a name.': '請先取名字。',
    'Delete “{0}”?': '要刪除「{0}」嗎？', 'Choose where each result goes instead.': '選好這些結果改去哪裡。', 'Next in order: {0}': '照順序是：{0}', '{0} gets its cards from this step. Who hands to it instead?': '「{0}」的卡是這一步交過去的，改由誰交？', 'Choose a step, or none': '選一個步驟，或都不交', 'None: it gets no cards from here': '都不交：它不會再從這裡收到卡', 'Choose every line first.': '每一項都選好才能刪。', 'Nothing leads here by name. The card goes on to {0}.': '沒有結果指名走到這裡。卡會直接到「{0}」。',
    'Who opens a card here': '誰會開卡到這裡', 'A person': '人', 'Remove {0}': '拿掉「{0}」', 'Connect a step of another workflow': '接上別的流程的某一步', 'Choose': '請選擇', 'What a card must bring': '卡要帶什麼來', 'Where cards come from': '卡片從哪裡來', 'How a card finishes': '卡片怎麼結束', 'The last step hands to':'最後一步交給', 'Last step':'最後一步', 'Results it can end with': '可以用哪些結果結束', 'What it leaves': '留下什麼', 'Go on to another workflow': '接著到別的流程', 'Choose a workflow': '選一個流程', 'Adds one last step before End that opens the new card.': '會在結束之前加一步，由它開新的卡。', 'Hand to {0}': '交給「{0}」', 'New workflow…': '新流程…',
    'What it is for': '用來做什麼', 'What comes in is set on Start. What goes out is set on End.': '收什麼在「開始」設定，交出什麼在「結束」設定。', 'Workflow name': '流程名稱', 'First step': '第一步', 'Will be saved as {0}': '會存成 {0}', 'Create': '建立', 'No workflows in this project': '這個專案還沒有流程', 'A workflow is the steps a card goes through.': '流程就是一張卡要走過的步驟。', 'Workflows here: {0}. Open one to edit it.': '這裡有 {0} 個流程，點一個打開。', 'Describe how to do this step.': '寫下這一步要怎麼做。', '{0} step':'{0} 步', '{0} steps': '{0} 步',
    'Loading…': '讀取中…', 'Saving…': '存檔中…', 'the file could not be written. Your changes are kept: {0}.': '檔案寫不進去。你的修改都還在：{0} 項。', 'Try again': '再試一次', 'This page cannot be read': '這一頁讀不出來', 'Line 14 is not in a form this editor knows. The file was not changed.': '第 14 行的寫法編輯器看不懂。檔案沒有被動過。', 'Save writes {0}': '存檔會寫入 {0}', 'The other save changed: {0}': '別人那次存檔改了：{0}', 'Extensions: {0}': '擴充：{0}', 'What the new card gets ({0})': '新的卡會拿到（{0}）',
    'You and the other save both changed this. Theirs: “{0}”': '你和別人都改了這裡。對方寫的是「{0}」', 'Keep mine': '留我的', 'Use theirs': '用對方的', 'Make a choice for each marked change': '標紅的修改都要選', 'Undo, with its edits: {0}': '復原，連同它的修改：{0} 項', 'Drop, with its edits: {0}': '放棄，連同它的修改：{0} 項', 'Remove “{0}” and what you wrote in it?': '要拿掉「{0}」和你寫在裡面的內容嗎？', 'These go too:': '這些會一起不見：', 'Remove them': '都拿掉', 'Keep them': '留著',
    'No step can be added before the first step.': '第一步之前不能加步驟。', 'Every workflow already uses this name.': '每個流程都已經用了這個名字。', 'Unnamed step': '還沒取名的步驟', 'It has no name.': '還沒取名。', 'What you wrote in this step goes too.': '你在這一步寫的內容會一起不見。', 'Another step has this name.': '已經有一步叫這個名字。', 'Another workflow has this name.': '已經有流程叫這個名字。', 'Give the workflow a name.': '請先取流程名稱。', 'Fix the name first': '先把名稱改好', 'Results are one English word each; a space becomes -. Not usable: {0}': '每個結果是一個英文字，空格會變成 -。不能用：{0}', 'The agent reports one of these words.': 'agent 會回報其中一個字。',
    'Until your last save it handed to {0}. {0} gets no cards from this step now.': '上次存檔時它會交給「{0}」。現在「{0}」不會再從這一步收到卡。', '{0} no longer hands over. The step stays there and needs a way of working.': '「{0}」不再交過來。那一步還在，要補上怎麼做。', 'Nobody opens a card here.': '沒有人會開卡到這裡。', 'Nothing says how it is done.': '沒寫怎麼做。', 'waits for the result': '會等結果', 'does not wait': '不等結果', 'Problem': '有問題', 'result': '結果',
    'Problems: {0}': '問題：{0}', 'No problems': '沒有問題', 'Unsaved changes: {0}': '還沒存：{0} 項', 'No unsaved changes': '沒有還沒存的修改', 'You can still save. Problems stay listed.': '還是可以存，問題會繼續列著。', 'Open step': '打開那一步', 'Open': '打開', 'No result leads here.': '沒有任何結果走到這裡。', 'No line says where “{0}” goes.': '沒寫「{0}」要去哪裡。', 'It hands to {0}, which is not here.': '它要交給 {0}，但找不到這個流程。',
    'Added step “{0}”': '加了步驟「{0}」', 'Deleted step “{0}”': '刪了步驟「{0}」', '{0}: {1}': '{0}：{1}', '“{0}” goes to {1}': '「{0}」改去「{1}」', 'removed result “{0}”': '拿掉結果「{0}」', 'hands to {0}': '交給「{0}」', 'no longer hands over': '不再交給別的流程', 'New workflow “{0}”': '新流程「{0}」', 'who opens a card': '誰會開卡', 'Writes {0}': '會寫入 {0}', 'This step is no longer here.': '這一步已經不在了。', 'There is no “{0}” any more. Reach the step from': '已經沒有「{0}」了。改由哪個結果走到這一步：', 'Saved: {0}': '已存：{0}', 'Extensions': '擴充', 'name': '名稱', 'More': '更多',
  };
