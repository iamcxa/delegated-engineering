import {part,openPart} from './step-controls.mjs';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';

const real = {};
for (const name of ['plan','learn','dev','council','review','docs']) {
  const path = 'docs/'+name+'/README.md';
  real[path] = await readFile(new URL('../../'+path,import.meta.url),'utf8');
}

async function mount(browser,{locale,theme,editor,pages=real,canEdit=true}) {
  const page = await browser.newPage({locale,colorScheme:theme,viewport:{width:1280,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const bundle = await readFile(editor ?? new URL('../shared/editor.mjs',import.meta.url),'utf8');
  await page.evaluate(async ({bundle,pages,canEdit}) => {
    const url = URL.createObjectURL(new Blob([bundle],{type:'text/javascript'}));
    const {mountWorkflowEditor} = await import(url);
    URL.revokeObjectURL(url);
    document.body.style.cssText='height:100vh;margin:0';
    mountWorkflowEditor(document.body,{kind:'paseo',language:navigator.language,canEdit,
      snapshot:{pages,version:'1'},save:async request=>{
        window.request=request;
        return {status:'saved',current:{pages:{...pages,...request.pages},version:'2'}};
      }});
  },{bundle,pages,canEdit});
  return page;
}

async function capture(page,out,name) {
  if (!out) return;
  await mkdir(out,{recursive:true});
  await page.screenshot({path:join(out,'trial4-'+name+'.png')});
}

function densePages() {
  const pages = {};
  const targets = ['east','north','south'];
  for (const name of ['alpha','beta','gamma',...targets]) {
    const calls = targets.includes(name) ? [null] : [...targets].reverse();
    const steps = calls.map((to,i) => '    - name: step-'+i+(i?'':'\n      initial: true')+
      (to?'\n      calls: "'+to+'"\n      wait: false':'')).join('\n');
    pages['docs/'+name+'/README.md'] = '---\nentity-type: task\nstages:\n  states:\n'+steps+'\n    - name: done\n      terminal: true\n---\n# '+name+'\n';
  }
  return pages;
}

async function pointOn(page,path,distance,offset=0) {
  const point = await path.evaluate((el,d) => {
    const p = el.getPointAtLength(d<0?el.getTotalLength()+d:d).matrixTransform(el.getScreenCTM());
    return [p.x,p.y];
  },distance);
  await page.mouse.move(point[0]+offset,point[1]);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
}

export async function walkTracing({browser,check,editor,out}) {
  for (const [locale,theme] of [['zh-TW','dark'],['en-US','light']]) {
    const page = await mount(browser,{locale,theme,editor});
    const f = page.frameLocator('iframe'), map = f.locator('.flows');
    const active = () => map.locator('.hand.hot').evaluateAll(els=>els.map(el=>el.dataset.source).sort().join(','));
    try {
      await f.locator('[data-act=all]').click();
      const paths = map.locator('.routes path');
      await pointOn(page,paths.first(),-40);
      check(await active()==='learn/closed,plan/filed',locale+' the shared trunk lights both incoming routes');
      await pointOn(page,paths.nth(1),50,4);
      check(await active()==='learn/closed' && await map.locator('.fstep.hot').count()===2 &&
        await map.locator('.routes .hot').evaluate(el=>parseFloat(getComputedStyle(el).strokeWidth)>=3) &&
        await paths.last().evaluate(el=>Number(getComputedStyle(el).opacity)<0.5),locale+' a branch lights only its own route and both endpoints');
      if (theme==='dark') await capture(page,out,'map-dark');
      await page.mouse.move(3,3);
      check(!await map.locator('.hot').count(),locale+' leaving the map restores every route');
      await map.locator('.fstep[data-arg="dev/scope"]').hover();
      check(await active()==='learn/closed,plan/filed,review/repair',locale+' destination hover includes both sides');
      await map.locator('.hand[data-source="dev/review"]').focus();
      check(await active()==='dev/review',locale+' focus follows the label');
      await map.locator('.hits path').first().focus();
      check(await active()==='plan/filed',locale+' keyboard focus follows a line');
      await page.setViewportSize({width:700,height:900});
      await f.locator('.flows:not(.mapped)').waitFor();
      await map.locator('.fstep[data-arg="plan/filed"]').hover();
      check(!await map.locator('.hot').count(),locale+' inline links do not dim');
    } finally { await page.close(); }

    const dense = await mount(browser,{locale,theme,editor,pages:densePages()});
    try {
      const frame = dense.frameLocator('iframe');
      await frame.locator('[data-act=all]').click();
      const paths = frame.locator('.routes path');
      check(await paths.count()===9,locale+' nine crossing hand-offs');
      await pointOn(dense,paths.first(),65);
      check(await frame.locator('.hand.hot').count()===1 && await frame.locator('.fstep.hot').count()===2,
        locale+' pointer isolates a branch on the dense map');
      await pointOn(dense,paths.first(),-35);
      check(await frame.locator('.hand.hot').count()===3,locale+' dense trunk shows all three sources');
    } finally { await dense.close(); }
  }
}

export async function walkResultHelp({browser,check,editor,out}) {
  for (const locale of ['en-US','zh-TW']) for (const canEdit of [true,false]) {
    const zh = locale==='zh-TW';
    const page = await mount(browser,{locale,theme:zh?'light':'dark',canEdit,editor});
    const f = page.frameLocator('iframe');
    const results = f.locator('.phase').last();
    const open = id => f.locator('[data-act=step][data-arg="'+id+'"]').click();
    const name = locale+(canEdit?' editable':' read-only');
    const shot = async state => {
      if (!canEdit || !out) return;
      await results.evaluate(el=>el.scrollIntoView({block:'center'}));
      await page.mouse.move(1,1);
      await capture(page,out,'results-'+state+'-'+locale);
    };
    try {
      await open('cut');
      await openPart(f,'done');const text = await results.innerText();
      check(text.includes(zh?'執行的人就回報這個結果':'Whoever does this step reports the result') &&
        text.includes(zh?'沒有另外列結果：做完就去「try」':'No results listed: when it is done the card goes to “try”'),name+' explains the default destination');
      if (canEdit) await openPart(f,'result');
      if (canEdit) check(await f.locator('#result').getAttribute('placeholder')===(zh?'例如：資料不夠':'For example: not enough data') &&
        await f.locator('#result').getAttribute('aria-label')===(zh?'結果名稱':'Result name'),name+' example retains the accessible name');
      await shot('empty');
      await open('try');
      check((await results.innerText()).includes(zh?'沒通過':'Not passed') && (await results.innerText()).includes(zh?'退回 cut':'Back to cut'),name+' explains the feedback return');
      await shot('named');
      await f.locator('#flow').selectOption('dev');
      await open('review');
      const waiting = await results.innerText();
      const expected = zh ? '「Review workflow」做完時會回報其中一個結果，卡片就照它走。這些名稱來自它的結尾。'
        : 'When “Review workflow” ends, it reports one of these results and the card follows it. The names come from its end.';
      check(await results.locator('p').count()===1 && await results.locator('p').innerText()===expected &&
        waiting.includes(zh?'沒通過':'Not passed') && !waiting.includes(zh?'退回 build':'Back to build'),name+' distinguishes a called workflow answer');
      await shot('waiting');
    } finally { await page.close(); }

    await checkStepDetails({browser,locale,canEdit,editor,check,name});
    const path = 'docs/plan/README.md';
    const plan = real[path].replace('name: cut','name: cut\n      calls: docs\n      wait: true')
      .replace('name: try','name: try\n      calls: docs\n      wait: true')
      .replace('name: intent','name: intent\n      calls: absent\n      wait: true');
    const calls = await mount(browser,{locale,theme:'light',canEdit,editor,pages:{...real,[path]:plan}});
    try {
      const frame = calls.frameLocator('iframe');
      const help = async id => {
        await frame.locator('[data-act=step][data-arg="'+id+'"]').click();
        return frame.locator('.phase').last().locator('p').allTextContents();
      };
      const empty = await help('cut');
      const expected = zh ? '「Documentation workflow」沒有寫它會有哪些結果。'
        : '“Documentation workflow” does not say how it can end.';
      const done=frame.locator('.phase').last().locator('[data-arg=done]');
      check(empty.length===1 && empty[0]===expected && await frame.locator('[data-arg=done] + .call-help').count()===1 &&
        (await done.innerText()).includes(zh?'完成':'Done') && (await done.innerText()).includes('try'),
        name+' explains a waiting call below the single default destination');
      const named = await help('try');
      check(named.length===1 && named[0].includes(zh?'這些名稱來自它的結尾':'The names come from its end'),name+' keeps waiting help for local results');
      const missing = await help('intent');
      check(missing.length===2 && missing[0].includes('absent') && missing[1].includes('cut'),name+' keeps the fallback for missing workflows');
    } finally { await calls.close(); }
  }
}

export async function walkFirstResult({browser,check,editor}) {
  for (const locale of ['en-US','zh-TW']) {
    const page = await mount(browser,{locale,theme:'light',editor});
    const f = page.frameLocator('iframe');
    const act = name => f.locator('[data-act="'+name+'"]').first();
    try {
      await f.locator('[data-act=step][data-arg=cut]').click();
      await openPart(f,'result');await f.locator('#result').fill('X');
      await f.locator('#dest').selectOption('intent');
      await act('route').click();
      await act('changes').click();
      const text = await f.locator('.drawer').innerText();
      await openPart(f,'route:PASSED');check(text.includes('X → intent') && text.includes('PASSED → try') &&
        await f.locator('[data-result=PASSED]').inputValue()==='try',locale+' shows both destinations in the change list');
      await act('undo').click();
      await act('drop').click();
      check(await f.locator('[data-result]').count()===0 && await f.locator('.phase:last-of-type [data-arg=done]').count()===1 && await f.locator('[data-arg^="route:"]').count()===0 && await act('save').isDisabled(),locale+' undo removes both routes together');
    } finally {await page.close();}
  }
}

async function checkStepDetails({browser,locale,canEdit,editor,check,name}) {
  const zh=locale==='zh-TW', pages={...real};
  const passed=zh?'通過':'Passed', rejected=zh?'沒通過':'Not passed';
  const change=(flow,pattern,text)=>{
    const path='docs/'+flow+'/README.md';
    pages[path]=real[path].replace(pattern,text);
  };
  change('plan','stages:',`on:
  workflow_dispatch: {}
  workflow_call:
    from:
      - flow: dev
        step: build
      - review/repair
  schedule:
    - name: nightly
      cron: "5 0 * * *"
stages:
  transitions:
    - from: intent
      to: cut
      label: PASSED
    - from: intent
      to: try
      label: "${passed}"
    - from: cut
      to: intent
      label: REJECTED
    - from: cut
      to: try
      label: "${rejected}"`);
  pages['docs/plan/README.md']=pages['docs/plan/README.md'].replace(/^input-from:.*\n/m,'');
  for(const target of ['review','council'])change(target,'stages:','inputs:\n  topic: {}\nstages:');
  const page=await mount(browser,{locale,theme:zh?'dark':'light',canEdit,editor,pages});
  const f=page.frameLocator('iframe'), side=f.locator('.side');
  const step=id=>f.locator('.node[data-arg="'+id+'"]').click();
  const flow=id=>f.locator('#flow').selectOption(id);
  try {
    await step('intent');
    const source=await side.locator('.predecessor').innerText();
    const openers=[zh?'人':'person','Development workflow','Review workflow',zh?'排程':'Schedule','nightly','5 0 * * *'];
    check(source===await f.locator('[data-act=start] .dim').textContent() && openers.every(word=>source.includes(word)),name+' manual, workflow and scheduled openers without input-from');
    await f.locator('[data-act=start]').click();
    const start=await side.innerText();
    check(openers.every(word=>start.includes(word)) && start.includes('build') && start.includes('repair'),name+' Start lists opener steps and schedule');
    for(const [id,key,label] of [['intent','PASSED',passed],['cut','REJECTED',rejected]]){
      await step(id);
      const labels=await f.locator('.draw .lbl').allTextContents();
      check((await part(f,'route:'+key).innerText()).startsWith(key+' ') &&
        (await part(f,'route:'+label).innerText()).startsWith(label+' ') && [key,label].every(word=>labels.includes(word)),
        name+' preserves distinct '+key+' and '+label+' on the step and diagram');
    }
    await step('try');
    const detail=key=>part(f,key).locator('small').allTextContents();
    check((await detail('route:REJECTED')).includes(zh?'最多 2 次，再不行就問我':'Up to 2 times, then ask me'),name+' plan/try shows the last return action');
    await flow('docs');await step('verify');
    check((await detail('route:REJECTED')).includes(zh?'這一步的退回次數沒有上限。':'This return has no limit.'),name+' docs/verify has unlimited returns');
    await flow('dev');await step('review');
    check((await detail('link')).includes(zh?'會等結果':'waits for the result'),name+' closed hand-off waits');
    if(canEdit){
      await openPart(f,'link');
      const given=f.locator('[data-give=topic]');
      await given.fill('OLDDRAFT');
      await f.locator('#step-link').selectOption('council');
      check(await given.inputValue()==='' && await f.locator('#step-link').inputValue()==='council',name+' shared input is cleared on a target change');
      await given.fill('NEW');
      await openPart(f,'result');await openPart(f,'link');
      check(await given.inputValue()==='NEW' && await f.locator('#step-link').inputValue()==='council' && !await side.locator('.field-error').count(),name+' edits now belong to the new target');
      await f.locator('#wait').uncheck();
      await openPart(f,'link');
      check((await detail('link')).includes(zh?'不等結果':'does not wait'),name+' closed hand-off does not wait');
      await f.locator('[data-act=save]').click();
      const saved=await page.evaluate(()=>window.request.pages['docs/dev/README.md']);
      check(saved.includes('topic: "NEW"') && !saved.includes('OLDDRAFT'),name+' the page sent to save holds only the new input');
    }
  } finally {await page.close();}
}
